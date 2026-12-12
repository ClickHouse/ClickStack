import type { ClickHouseClient } from '@clickhouse/client';
import { createClient } from '@clickhouse/client';

import { ClickhouseClient as HdxClickhouseClient } from '@/clickhouse/node';
import { Metadata, MetadataCache } from '@/core/metadata';
import {
  ChartConfigWithOptDateRange,
  DisplayType,
  MetricsDataType,
} from '@/types';

// A metric chart with a Series Limit and a group-by returns only the top N
// groups from ClickHouse, ranked like a log chart ranks them.
describe('seriesLimit on metric charts (integration)', () => {
  let client: ClickHouseClient;
  let hdxClient: HdxClickhouseClient;
  let metadata: Metadata;

  const DATABASE = 'default';
  const GAUGE_TABLE = 'series_limit_gauge_int_test';
  const SUM_TABLE = 'series_limit_sum_int_test';
  const HIST_TABLE = 'series_limit_histogram_int_test';
  const EXP_HIST_TABLE = 'series_limit_exp_histogram_int_test';
  const LOG_TABLE = 'series_limit_logs_int_test';

  const HOSTS = ['h1', 'h2', 'h3', 'h4', 'h5'];
  // Two 5 minute buckets.
  const MINUTES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const FIRST_BUCKET = '2025-04-15T10:00:00Z';
  const SECOND_BUCKET = '2025-04-15T10:05:00Z';

  // Inserts are server-local strings; the CI ClickHouse runs in UTC.
  const insertTs = (minute: number) =>
    `2025-04-15 10:${String(minute).padStart(2, '0')}:00`;

  // Columns of docker/otel-collector/schema/seed/00003_otel_metrics.sql that
  // every metric table shares.
  const COMMON_COLUMNS = `
    ResourceAttributes Map(LowCardinality(String), String),
    ResourceSchemaUrl String,
    ScopeName String,
    ScopeVersion String,
    ScopeAttributes Map(LowCardinality(String), String),
    ScopeDroppedAttrCount UInt32,
    ScopeSchemaUrl String,
    ServiceName LowCardinality(String),
    MetricName LowCardinality(String),
    MetricDescription String,
    MetricUnit String,
    Attributes Map(LowCardinality(String), String),
    StartTimeUnix DateTime,
    TimeUnix DateTime,
    Flags UInt32`;
  const ENGINE = `ENGINE = MergeTree PARTITION BY toDate(TimeUnix)
    ORDER BY (ServiceName, MetricName, toStartOfHour(TimeUnix), cityHash64(Attributes), TimeUnix)`;

  const commonFields = (metricName: string, minute: number, host: string) => ({
    ResourceAttributes: { 'service.name': 'svc', host },
    ResourceSchemaUrl: '',
    ScopeName: '',
    ScopeVersion: '',
    ScopeAttributes: {},
    ScopeDroppedAttrCount: 0,
    ScopeSchemaUrl: '',
    ServiceName: 'svc',
    MetricName: metricName,
    MetricDescription: '',
    MetricUnit: '',
    Attributes: {},
    StartTimeUnix: insertTs(0),
    TimeUnix: insertTs(minute),
    Flags: 0,
  });

  // Host hN grows by 10 * N a minute (or is 10 * N for the gauge), so h5 and
  // h4 are the top 2 in every bucket.
  const growth = (host: string) => 10 * (HOSTS.indexOf(host) + 1);

  // Per-bucket values whose top 2 by highest bucket (h1, h2) differ from the
  // top 2 by average over the whole range (h2, h3).
  const SPIKE_SERIES = [
    { host: 'h1', first: 10, second: 100 },
    { host: 'h2', first: 60, second: 60 },
    { host: 'h3', first: 58, second: 58 },
    { host: 'h4', first: 20, second: 20 },
    { host: 'h5', first: 30, second: 30 },
  ];
  const spikePoints = SPIKE_SERIES.flatMap(({ host, first, second }) =>
    MINUTES.map(minute => ({
      host,
      minute,
      value: minute < 5 ? first : second,
    })),
  );

  const metricTables = {
    gauge: GAUGE_TABLE,
    sum: SUM_TABLE,
    histogram: HIST_TABLE,
    summary: 'unused',
    'exponential histogram': EXP_HIST_TABLE,
  };

  const dateRange: [Date, Date] = [
    new Date('2025-04-14'),
    new Date('2025-04-16'),
  ];

  // Rows as host -> time bucket -> value. Gauge and sum name the group column
  // after its expression; histograms pack the group-by values into one array.
  const seriesByHost = (result: {
    data: unknown[];
    meta?: { name: string }[];
  }) => {
    const groupColumn = result.meta?.find(
      m => m.name !== 'Value' && m.name !== '__hdx_time_bucket',
    )?.name;
    const series = new Map<string, Map<string, number>>();
    for (const row of result.data as Record<string, unknown>[]) {
      const group = new Map(Object.entries(row)).get(groupColumn ?? '');
      const host = String(Array.isArray(group) ? group[0] : group);
      const points = series.get(host) ?? new Map<string, number>();
      points.set(String(row.__hdx_time_bucket), Number(row.Value));
      series.set(host, points);
    }
    return series;
  };

  const queryMetricChart = (
    metricType: MetricsDataType,
    metricName: string,
    aggFn: string,
    seriesLimit?: number,
  ) =>
    hdxClient.queryChartConfig({
      config: {
        displayType: DisplayType.Line,
        connection: 'test-connection',
        metricTables,
        from: { databaseName: DATABASE, tableName: '' },
        select: [
          {
            aggFn,
            aggCondition: '',
            aggConditionLanguage: 'sql',
            valueExpression: 'Value',
            alias: 'Value',
            metricName,
            metricType,
          },
        ],
        where: '',
        whereLanguage: 'sql',
        timestampValueExpression: 'TimeUnix',
        dateRange,
        granularity: '5 minute',
        groupBy: "ResourceAttributes['host']",
        ...(seriesLimit != null ? { seriesLimit } : {}),
      } as ChartConfigWithOptDateRange,
      metadata,
      querySettings: undefined,
    });

  beforeAll(async () => {
    const host = process.env.CLICKHOUSE_HOST || 'http://localhost:8123';
    const username = process.env.CLICKHOUSE_USER || 'default';
    const password = process.env.CLICKHOUSE_PASSWORD || '';

    client = createClient({ url: host, username, password });
    hdxClient = new HdxClickhouseClient({ host, username, password });

    await client.command({
      query: `CREATE OR REPLACE TABLE ${DATABASE}.${GAUGE_TABLE} (
        ${COMMON_COLUMNS},
        Value Float64
      ) ${ENGINE}`,
    });
    await client.command({
      query: `CREATE OR REPLACE TABLE ${DATABASE}.${SUM_TABLE} (
        ${COMMON_COLUMNS},
        Value Float64,
        AggregationTemporality Int32,
        IsMonotonic Bool
      ) ${ENGINE}`,
    });
    await client.command({
      query: `CREATE OR REPLACE TABLE ${DATABASE}.${HIST_TABLE} (
        ${COMMON_COLUMNS},
        Count UInt64,
        Sum Float64,
        BucketCounts Array(UInt64),
        ExplicitBounds Array(Float64),
        Min Float64,
        Max Float64,
        AggregationTemporality Int32
      ) ${ENGINE}`,
    });
    await client.command({
      query: `CREATE OR REPLACE TABLE ${DATABASE}.${EXP_HIST_TABLE} (
        ${COMMON_COLUMNS},
        Count UInt64,
        Sum Float64,
        Scale Int32,
        ZeroCount UInt64,
        PositiveOffset Int32,
        PositiveBucketCounts Array(UInt64),
        NegativeOffset Int32,
        NegativeBucketCounts Array(UInt64),
        Min Float64,
        Max Float64,
        AggregationTemporality Int32
      ) ${ENGINE}`,
    });
    await client.command({
      query: `CREATE OR REPLACE TABLE ${DATABASE}.${LOG_TABLE} (
        Timestamp DateTime,
        Host String,
        Value Float64
      ) ENGINE = MergeTree ORDER BY (Host, Timestamp)`,
    });

    const hostMinutes = HOSTS.flatMap(host =>
      MINUTES.map(minute => ({ host, minute })),
    );
    // h4 and h5 tie for the highest value.
    const tieValues = new Map([
      ['h1', 10],
      ['h2', 20],
      ['h3', 30],
      ['h4', 50],
      ['h5', 50],
    ]);

    await client.insert({
      table: `${DATABASE}.${GAUGE_TABLE}`,
      values: [
        ...hostMinutes.map(({ host, minute }) => ({
          ...commonFields('repro.many', minute, host),
          Value: growth(host),
        })),
        ...spikePoints.map(({ host, minute, value }) => ({
          ...commonFields('repro.spike', minute, host),
          Value: value,
        })),
        ...hostMinutes.map(({ host, minute }) => ({
          ...commonFields('repro.tie', minute, host),
          Value: tieValues.get(host),
        })),
      ],
      format: 'JSONEachRow',
    });

    // Cumulative counters, histograms and native histograms.
    await client.insert({
      table: `${DATABASE}.${SUM_TABLE}`,
      values: hostMinutes.map(({ host, minute }) => ({
        ...commonFields('repro.many', minute, host),
        Value: growth(host) * minute,
        AggregationTemporality: 2,
        IsMonotonic: true,
      })),
      format: 'JSONEachRow',
    });
    await client.insert({
      table: `${DATABASE}.${HIST_TABLE}`,
      values: hostMinutes.map(({ host, minute }) => ({
        ...commonFields('repro.many', minute, host),
        Count: growth(host) * minute,
        Sum: 0,
        BucketCounts: [growth(host) * minute, 0, 0],
        ExplicitBounds: [10, 30],
        Min: 0,
        Max: 0,
        AggregationTemporality: 2,
      })),
      format: 'JSONEachRow',
    });
    await client.insert({
      table: `${DATABASE}.${EXP_HIST_TABLE}`,
      values: hostMinutes.map(({ host, minute }) => ({
        ...commonFields('repro.many', minute, host),
        Count: growth(host) * minute,
        Sum: 0,
        Scale: 3,
        ZeroCount: 0,
        PositiveOffset: 8,
        PositiveBucketCounts: [growth(host) * minute],
        NegativeOffset: 0,
        NegativeBucketCounts: [],
        Min: 0,
        Max: 0,
        AggregationTemporality: 2,
      })),
      format: 'JSONEachRow',
    });

    await client.insert({
      table: `${DATABASE}.${LOG_TABLE}`,
      values: spikePoints.map(({ host, minute, value }) => ({
        Timestamp: insertTs(minute),
        Host: host,
        Value: value,
      })),
      format: 'JSONEachRow',
    });
  });

  beforeEach(() => {
    metadata = new Metadata(hdxClient, new MetadataCache());
  });

  afterAll(async () => {
    for (const table of [
      GAUGE_TABLE,
      SUM_TABLE,
      HIST_TABLE,
      EXP_HIST_TABLE,
      LOG_TABLE,
    ]) {
      await client.command({
        query: `DROP TABLE IF EXISTS ${DATABASE}.${table}`,
      });
    }
    await hdxClient.close();
    await client.close();
  });

  // h5's gauge reads 50. A counter's first point has no previous point, so
  // the first bucket holds 4 minutes of growth and the second holds 5.
  it.each([
    [MetricsDataType.Gauge, 'avg', [50, 50]],
    [MetricsDataType.Sum, 'sum', [200, 250]],
    [MetricsDataType.Histogram, 'count', [200, 250]],
    [MetricsDataType.ExponentialHistogram, 'count', [200, 250]],
  ] as const)(
    'returns the top 2 %s series with seriesLimit 2 (%s)',
    async (metricType, aggFn, [first, second]) => {
      const unlimited = seriesByHost(
        await queryMetricChart(metricType, 'repro.many', aggFn),
      );
      const limited = seriesByHost(
        await queryMetricChart(metricType, 'repro.many', aggFn, 2),
      );

      expect([...unlimited.keys()].sort()).toEqual(HOSTS);
      expect([...limited.keys()].sort()).toEqual(['h4', 'h5']);
      expect(limited.get('h5')).toEqual(
        new Map([
          [FIRST_BUCKET, first],
          [SECOND_BUCKET, second],
        ]),
      );
      for (const host of ['h4', 'h5']) {
        expect(limited.get(host)).toEqual(unlimited.get(host));
      }
    },
  );

  // A leaked helper column, a renamed group column or duplicated rows would
  // not show in the per-host values above.
  it.each([
    [MetricsDataType.Gauge, 'avg'],
    [MetricsDataType.Sum, 'sum'],
    [MetricsDataType.Histogram, 'count'],
    [MetricsDataType.ExponentialHistogram, 'count'],
  ] as const)(
    'keeps the %s result columns and returns one row per kept host and bucket (%s)',
    async (metricType, aggFn) => {
      const unlimited = await queryMetricChart(metricType, 'repro.many', aggFn);
      const limited = await queryMetricChart(
        metricType,
        'repro.many',
        aggFn,
        2,
      );
      const bucketCount = [FIRST_BUCKET, SECOND_BUCKET].length;

      expect(unlimited.meta?.map(m => m.name)).toContain('__hdx_time_bucket');
      expect(limited.meta).toEqual(unlimited.meta);
      expect(unlimited.data).toHaveLength(HOSTS.length * bucketCount);
      expect(limited.data).toHaveLength(2 * bucketCount);
    },
  );

  it.each([
    [MetricsDataType.Gauge, 'avg', 5],
    [MetricsDataType.Gauge, 'avg', 8],
    [MetricsDataType.Histogram, 'count', 5],
    [MetricsDataType.Histogram, 'count', 8],
  ] as const)(
    'keeps every %s series when seriesLimit is at least the number of groups (%s, %p)',
    async (metricType, aggFn, seriesLimit) => {
      const unlimited = await queryMetricChart(metricType, 'repro.many', aggFn);
      const limited = await queryMetricChart(
        metricType,
        'repro.many',
        aggFn,
        seriesLimit,
      );

      expect(limited.data).toHaveLength(unlimited.data.length);
      expect(seriesByHost(limited)).toEqual(seriesByHost(unlimited));
    },
  );

  // renderSeriesLimitCte orders by the peak, then by the group values.
  it('breaks a tie on the peak by the group values', async () => {
    const top1 = seriesByHost(
      await queryMetricChart(MetricsDataType.Gauge, 'repro.tie', 'avg', 1),
    );
    const top2 = seriesByHost(
      await queryMetricChart(MetricsDataType.Gauge, 'repro.tie', 'avg', 2),
    );

    expect([...top1.keys()]).toEqual(['h4']);
    expect([...top2.keys()].sort()).toEqual(['h4', 'h5']);
  });

  it('ranks groups by their highest bucket, as a log chart does', async () => {
    const metricHosts = [
      ...seriesByHost(
        await queryMetricChart(MetricsDataType.Gauge, 'repro.spike', 'avg', 2),
      ).keys(),
    ].sort();

    const logConfig: ChartConfigWithOptDateRange = {
      displayType: DisplayType.Line,
      connection: 'test-connection',
      from: { databaseName: DATABASE, tableName: LOG_TABLE },
      select: [
        {
          aggFn: 'avg',
          aggCondition: '',
          valueExpression: 'Value',
          alias: 'Value',
        },
      ],
      where: '',
      whereLanguage: 'sql',
      timestampValueExpression: 'Timestamp',
      dateRange,
      granularity: '5 minute',
      groupBy: 'Host',
      seriesLimit: 2,
    };
    const logResult = await hdxClient.queryChartConfig({
      config: logConfig,
      metadata,
      querySettings: undefined,
    });
    const logHosts = [
      ...new Set(
        (logResult.data as Array<{ Host: string }>).map(row => row.Host),
      ),
    ].sort();

    expect(logHosts).toEqual(['h1', 'h2']);
    expect(metricHosts).toEqual(logHosts);
  });
});
