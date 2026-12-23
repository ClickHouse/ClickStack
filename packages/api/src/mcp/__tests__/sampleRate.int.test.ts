import { SourceKind } from '@hyperdx/common-utils/dist/types';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';

import * as config from '@/config';
import {
  bulkInsertData,
  DEFAULT_DATABASE,
  DEFAULT_TRACES_TABLE,
  getLoggedInAgent,
  getServer,
} from '@/fixtures';
import Connection from '@/models/connection';
import { Source, type SourceDocument } from '@/models/source';

import { callTool, createTestClient, getFirstText } from './mcpTestUtils';

// The traces table is not truncated between tests, so every query is scoped
// to this run's services.
const RUN = `sr${Date.now()}`;
const MAIN = `${RUN}-main`;
const BREAKDOWN = `${RUN}-breakdown`;
const EXPR_BREAKDOWN = `${RUN}-expr-breakdown`;
const HUGE_BREAKDOWN = `${RUN}-huge-breakdown`;
const LONE = `${RUN}-lone`;
const PARTIAL = `${RUN}-partial`;
const MS = 1e6;

type Span = {
  name: string;
  service?: string;
  /** SpanAttributes['SampleRate']; omitted spans are unsampled (weight 1). */
  rate?: string;
  durationMs?: number;
  error?: boolean;
  traceId?: string;
};

// Current window, MAIN service: 6 heartbeat spans of weight 1 and 2 failed
// charges sampled 1-in-10, so 26 events from 8 rows. The baseline window has
// only heartbeats.
const HEARTBEATS = 6;
const CHARGES = 2;
const CHARGE_RATE = 10;
const CHARGE_EVENTS = CHARGES * CHARGE_RATE;
const TOTAL_EVENTS = HEARTBEATS + CHARGE_EVENTS;

// LONE service: 24 heartbeats in each window, plus one current-window refund
// sampled 1-in-1000. One row with most of the weight is not a pattern signal.
const LONE_HEARTBEATS = 24;
const LONE_RATE = 1000;

// PARTIAL service: more rows than the sample size, with mixed weights.
const PARTIAL_HITS = 15;
const PARTIAL_MISSES = 15;
const PARTIAL_MISS_RATE = 10;
const PARTIAL_EVENTS = PARTIAL_HITS + PARTIAL_MISSES * PARTIAL_MISS_RATE;
const PARTIAL_SAMPLE_SIZE = 10;

// Large enough that 50ms (5e7ns) * rate overflows UInt64 (~1.8e19).
const HUGE_RATE = 1e12;

describe('MCP tools respect the trace source sample rate', () => {
  const server = getServer();
  let client: Client;
  let source: SourceDocument;
  let sourceFields: Record<string, unknown>;
  const now = Date.now();
  const minutesAgo = (m: number) => new Date(now - m * 60_000).toISOString();
  const current = { startTime: minutesAgo(5), endTime: minutesAgo(0) };
  const baseline = { startTime: minutesAgo(10), endTime: minutesAgo(5) };
  const mainWhere = `ServiceName = '${MAIN}'`;
  const loneWhere = `ServiceName = '${LONE}'`;

  async function insertSpans(minutes: number, spans: Span[]) {
    await bulkInsertData(
      `${DEFAULT_DATABASE}.${DEFAULT_TRACES_TABLE}`,
      spans.map((s, i) => ({
        Timestamp: new Date(now - minutes * 60_000 + i),
        TraceId: s.traceId ?? `${RUN}-${minutes}-${i}`,
        SpanId: `${RUN}-${minutes}-span-${i}`,
        ParentSpanId: '',
        SpanName: s.name,
        SpanKind: 'Server',
        ServiceName: s.service ?? MAIN,
        Duration: (s.durationMs ?? 100) * MS,
        StatusCode: s.error ? 'Error' : 'Ok',
        StatusMessage: s.error ? 'card declined' : '',
        SpanAttributes: s.rate ? { SampleRate: s.rate } : {},
        ResourceAttributes: {},
      })),
    );
  }

  const heartbeats = (): Span[] =>
    Array.from({ length: HEARTBEATS }, (_, i) => ({
      name: 'heartbeat',
      // Half carry an explicit rate of 1, half none: both weigh 1.
      ...(i % 2 ? { rate: '1' } : {}),
    }));

  beforeAll(async () => {
    await server.start();
    await insertSpans(2, [
      ...heartbeats(),
      ...Array.from({ length: CHARGES }, () => ({
        name: 'charge card failed',
        rate: String(CHARGE_RATE),
        durationMs: 1000,
        error: true,
      })),
    ]);
    await insertSpans(7, heartbeats());
    const breakdownTrace = (service: string, rate: string): Span[] => [
      { name: 'checkout', service, traceId: `${service}-trace` },
      ...Array.from({ length: 2 }, () => ({
        name: 'db query',
        service,
        traceId: `${service}-trace`,
        rate,
        durationMs: 50,
      })),
    ];
    await insertSpans(3, [
      ...breakdownTrace(BREAKDOWN, '10'),
      ...breakdownTrace(EXPR_BREAKDOWN, '10'),
      ...breakdownTrace(HUGE_BREAKDOWN, String(HUGE_RATE)),
    ]);
    const loneHeartbeats = (): Span[] =>
      Array.from({ length: LONE_HEARTBEATS }, () => ({
        name: 'heartbeat',
        service: LONE,
      }));
    await insertSpans(1, [
      ...loneHeartbeats(),
      { name: 'refund issued', service: LONE, rate: String(LONE_RATE) },
    ]);
    await insertSpans(8, loneHeartbeats());
    await insertSpans(4, [
      ...Array.from({ length: PARTIAL_HITS }, () => ({
        name: 'cache hit',
        service: PARTIAL,
      })),
      ...Array.from({ length: PARTIAL_MISSES }, () => ({
        name: 'cache miss',
        service: PARTIAL,
        rate: String(PARTIAL_MISS_RATE),
      })),
    ]);
  });

  beforeEach(async () => {
    const { team, user } = await getLoggedInAgent(server);
    const connection = await Connection.create({
      team: team._id,
      name: 'Default',
      host: config.CLICKHOUSE_HOST,
      username: config.CLICKHOUSE_USER,
      password: config.CLICKHOUSE_PASSWORD,
    });
    sourceFields = {
      kind: SourceKind.Trace,
      team: team._id,
      from: { databaseName: DEFAULT_DATABASE, tableName: DEFAULT_TRACES_TABLE },
      timestampValueExpression: 'Timestamp',
      connection: connection._id,
      name: 'Traces',
      traceIdExpression: 'TraceId',
      spanIdExpression: 'SpanId',
      parentSpanIdExpression: 'ParentSpanId',
      spanNameExpression: 'SpanName',
      spanKindExpression: 'SpanKind',
      durationExpression: 'Duration',
      durationPrecision: 9,
      serviceNameExpression: 'ServiceName',
      statusCodeExpression: 'StatusCode',
      statusMessageExpression: 'StatusMessage',
      sampleRateExpression: "SpanAttributes['SampleRate']",
    };
    source = await Source.create(sourceFields);
    client = await createTestClient({
      teamId: team._id.toString(),
      userId: user._id.toString(),
    });
  });

  afterEach(async () => {
    await client.close();
    await server.clearDBs();
  });

  afterAll(async () => {
    await server.stop();
  });

  const run = async (name: string, args: Record<string, unknown>) => {
    const result = await callTool(client, name, args);
    expect(result.isError ? getFirstText(result) : undefined).toBeUndefined();
    return JSON.parse(getFirstText(result));
  };
  const call = (name: string, args: Record<string, unknown>) =>
    run(name, { sourceId: source._id.toString(), ...args });

  const bySpanName = (rows: Record<string, unknown>[], key: string) =>
    Object.fromEntries(rows.map(r => [r.SpanName, Number(r[key])]));

  it('clickstack_table weights count, sum, avg and quantiles', async () => {
    const output = await call('clickstack_table', {
      select: [
        { aggFn: 'count', alias: 'n' },
        { aggFn: 'sum', valueExpression: 'Duration', alias: 'total' },
        { aggFn: 'avg', valueExpression: 'Duration', alias: 'mean' },
        {
          aggFn: 'quantile',
          level: 0.5,
          valueExpression: 'Duration',
          alias: 'p50',
        },
      ],
      where: mainWhere,
      whereLanguage: 'sql',
      ...current,
    });
    expect(output.sampleRateCorrected).toBe(true);
    const [row] = output.result.data;
    expect(Number(row.n)).toBe(TOTAL_EVENTS);
    expect(Number(row.total)).toBe(
      (HEARTBEATS * 100 + CHARGE_EVENTS * 1000) * MS,
    );
    expect(Number(row.mean)).toBeCloseTo(
      ((HEARTBEATS * 100 + CHARGE_EVENTS * 1000) * MS) / TOTAL_EVENTS,
    );
    // 20 of 26 events are 1000ms charges; unweighted, 6 of 8 rows are 100ms.
    expect(Number(row.p50)).toBeCloseTo(1000 * MS, -3);

    const grouped = await call('clickstack_table', {
      select: [{ aggFn: 'count', alias: 'n' }],
      groupBy: 'SpanName',
      where: mainWhere,
      whereLanguage: 'sql',
      ...current,
    });
    expect(bySpanName(grouped.result.data, 'n')).toEqual({
      heartbeat: HEARTBEATS,
      'charge card failed': CHARGE_EVENTS,
    });
  });

  it('clickstack_table orders an unaliased count by its weighted value', async () => {
    // Heartbeat has the most rows (6 vs 2), the charges the most events (20).
    const output = await call('clickstack_table', {
      select: [{ aggFn: 'count' }],
      groupBy: 'SpanName',
      orderBy: 'count DESC',
      limit: 1,
      where: mainWhere,
      whereLanguage: 'sql',
      ...current,
    });
    expect(output.result.data).toEqual([
      expect.objectContaining({ SpanName: 'charge card failed' }),
    ]);
  });

  it('clickstack_timeseries weights count', async () => {
    const output = await call('clickstack_timeseries', {
      select: [{ aggFn: 'count', alias: 'n' }],
      where: mainWhere,
      whereLanguage: 'sql',
      ...current,
    });
    expect(output.sampleRateCorrected).toBe(true);
    const total = output.result.data.reduce(
      (sum: number, r: Record<string, unknown>) => sum + Number(r.n),
      0,
    );
    expect(total).toBe(TOTAL_EVENTS);
  });

  it('clickstack_query_tile weights dashboard tiles', async () => {
    const saved = await run('clickstack_save_dashboard', {
      name: 'Sampled',
      tiles: [
        {
          name: 'Events',
          config: {
            displayType: 'number',
            sourceId: source._id.toString(),
            select: [
              { aggFn: 'count', where: mainWhere, whereLanguage: 'sql' },
            ],
          },
        },
      ],
    });
    const tileId = saved.tiles[0].id;
    const countOf = (data: Record<string, unknown>[]) =>
      Number(Object.values(data[0])[0]);

    const tile = await run('clickstack_query_tile', {
      dashboardId: saved.id,
      tileId,
      ...current,
    });
    expect(tile.sampleRateCorrected).toBe(true);
    expect(countOf(tile.result.data)).toBe(TOTAL_EVENTS);
  });

  it('clickstack_event_patterns weights the total and each pattern', async () => {
    const output = await call('clickstack_event_patterns', {
      where: mainWhere,
      whereLanguage: 'sql',
      ...current,
    });
    expect(output.summary.totalCount).toBe(TOTAL_EVENTS);
    expect(output.summary.sampledCount).toBe(HEARTBEATS + CHARGES);
    expect(output.summary.sampleRateCorrected).toBe(true);
    const charge = output.patterns.find(
      (p: { pattern: string }) => p.pattern === 'charge card failed',
    );
    expect(charge).toMatchObject({
      sampleCount: CHARGES,
      estimatedCount: CHARGE_EVENTS,
    });
    expect(charge.shareOfTotal).toBeCloseTo(CHARGE_EVENTS / TOTAL_EVENTS, 4);
  });

  it('clickstack_event_patterns scales weighted estimates to a partial sample', async () => {
    const output = await call('clickstack_event_patterns', {
      where: `ServiceName = '${PARTIAL}'`,
      whereLanguage: 'sql',
      sampleSize: PARTIAL_SAMPLE_SIZE,
      ...current,
    });
    expect(output.summary.totalCount).toBe(PARTIAL_EVENTS);
    expect(output.summary.sampledCount).toBe(PARTIAL_SAMPLE_SIZE);
    // Which rows are sampled varies, but the weighted estimates always add up
    // to the weighted total (each pattern rounds, so allow 1 per pattern).
    const estimated = output.patterns.reduce(
      (sum: number, p: { estimatedCount: number }) => sum + p.estimatedCount,
      0,
    );
    expect(Math.abs(estimated - PARTIAL_EVENTS)).toBeLessThanOrEqual(
      output.patterns.length,
    );
  });

  it('clickstack_emerging_signals weights shares and counts', async () => {
    const output = await call('clickstack_emerging_signals', {
      where: mainWhere,
      whereLanguage: 'sql',
      currentStartTime: current.startTime,
      currentEndTime: current.endTime,
      baselineStartTime: baseline.startTime,
      baselineEndTime: baseline.endTime,
    });
    expect(output.summary.currentWindow.total).toBe(TOTAL_EVENTS);
    expect(output.summary.baselineWindow.total).toBe(HEARTBEATS);
    const charge = output.emerging.find(
      (e: { pattern: string }) => e.pattern === 'charge card failed',
    );
    expect(charge).toMatchObject({
      status: 'new',
      currentEstimatedCount: CHARGE_EVENTS,
    });
    expect(charge.currentShare).toBeCloseTo(CHARGE_EVENTS / TOTAL_EVENTS, 4);
  });

  it('clickstack_emerging_signals does not report one heavily weighted row as new', async () => {
    const output = await call('clickstack_emerging_signals', {
      where: loneWhere,
      whereLanguage: 'sql',
      currentStartTime: current.startTime,
      currentEndTime: current.endTime,
      baselineStartTime: baseline.startTime,
      baselineEndTime: baseline.endTime,
    });
    expect(output.summary.currentWindow.total).toBe(
      LONE_HEARTBEATS + LONE_RATE,
    );
    expect(
      output.emerging.map((e: { pattern: string }) => e.pattern),
    ).not.toContain('refund issued');
  });

  it('clickstack_event_deltas weights value shares', async () => {
    const output = await call('clickstack_event_deltas', {
      target: { ...current, where: mainWhere, whereLanguage: 'sql' },
      baseline: { ...baseline, where: mainWhere, whereLanguage: 'sql' },
      includeHidden: true,
      topN: 100,
    });
    expect(output.summary.sampleRateCorrected).toBe(true);
    const properties = [...output.properties, ...(output.hidden ?? [])];
    const spanName = properties.find(
      (p: { key: string }) => p.key === 'SpanName',
    );
    // Sample-support counts stay in rows.
    expect(spanName.targetCount).toBe(HEARTBEATS + CHARGES);
    const charge = spanName.topDeltas.find(
      (d: { value: string }) => d.value === 'charge card failed',
    );
    expect(charge.targetPct).toBeCloseTo(
      (CHARGE_EVENTS / TOTAL_EVENTS) * 100,
      4,
    );
    expect(
      properties.some((p: { key: string }) =>
        p.key.includes('__hdx_sample_weight'),
      ),
    ).toBe(false);
  });

  it('clickstack_search with denoise weights the noisy-pattern estimates', async () => {
    const output = await call('clickstack_search', {
      where: mainWhere,
      whereLanguage: 'sql',
      denoise: true,
      ...current,
    });
    expect(output.denoised.sampleRateCorrected).toBe(true);
    // Search rows are raw spans, so the search result itself is not corrected.
    expect(output.sampleRateCorrected).toBeUndefined();
    const charge = output.denoised.removedPatterns.find(
      (p: { pattern: string }) => p.pattern === 'charge card failed',
    );
    expect(charge).toMatchObject({
      sampleCount: CHARGES,
      estimatedCount: CHARGE_EVENTS,
    });
  });

  it('clickstack_search with denoise judges noise by sampled rows, not weight', async () => {
    // Heartbeats are 24 of 25 rows but ~2% of the weight; the refund is the
    // reverse. Denoise drops rows, so the heartbeats go and the refund stays.
    const output = await call('clickstack_search', {
      where: loneWhere,
      whereLanguage: 'sql',
      denoise: true,
      ...current,
    });
    expect(output.denoised.removedPatterns).toEqual([
      {
        pattern: 'heartbeat',
        sampleCount: LONE_HEARTBEATS,
        estimatedCount: LONE_HEARTBEATS,
      },
    ]);
    expect(output.denoised.filteredRowCount).toBe(1);
  });

  it('clickstack_trace_top_time_consuming_ops weights child calls and time', async () => {
    const output = await call('clickstack_trace_top_time_consuming_ops', {
      parentFilter: `ServiceName = '${BREAKDOWN}' AND SpanName = 'checkout'`,
      ...current,
    });
    expect(output.summary.sampleRateCorrected).toBe(true);
    expect(output.operations).toEqual([
      expect.objectContaining({
        operation: 'db query',
        calls: 20,
        inParents: 1,
        totalTimeMs: 1000,
        p50Ms: 50,
      }),
    ]);
  });

  it('clickstack_trace_top_time_consuming_ops weights a compound duration expression', async () => {
    const exprSource = await Source.create({
      ...sourceFields,
      name: 'Traces (duration expression)',
      // Not a single column, so the weight must multiply the whole expression.
      durationExpression: 'Duration + 0',
    });
    const output = await run('clickstack_trace_top_time_consuming_ops', {
      sourceId: exprSource._id.toString(),
      parentFilter: `ServiceName = '${EXPR_BREAKDOWN}' AND SpanName = 'checkout'`,
      ...current,
    });
    expect(output.operations).toEqual([
      expect.objectContaining({
        operation: 'db query',
        calls: 20,
        totalTimeMs: 1000,
      }),
    ]);
  });

  it('clickstack_trace_top_time_consuming_ops does not overflow on large sample rates', async () => {
    const output = await call('clickstack_trace_top_time_consuming_ops', {
      parentFilter: `ServiceName = '${HUGE_BREAKDOWN}' AND SpanName = 'checkout'`,
      ...current,
    });
    expect(output.operations).toEqual([
      expect.objectContaining({
        operation: 'db query',
        calls: 2 * HUGE_RATE,
        totalTimeMs: 2 * HUGE_RATE * 50,
      }),
    ]);
  });

  it('clickstack_service_health weights requests and errors', async () => {
    const output = await call('clickstack_service_health', {
      where: mainWhere,
      whereLanguage: 'sql',
      ...current,
    });
    const main = output.services.find(
      (s: { service: string }) => s.service === MAIN,
    );
    expect(main.current).toMatchObject({
      requests: TOTAL_EVENTS,
      errors: CHARGE_EVENTS,
    });
  });

  it('clickstack_list_sources exposes the sample rate for raw SQL', async () => {
    const parsed = await run('clickstack_list_sources', {});
    const trace = parsed.sources.find(
      (s: { id: string }) => s.id === source._id.toString(),
    );
    expect(trace.keyColumns.sampleRate).toBe("SpanAttributes['SampleRate']");
    expect(parsed.sampleRateUsage).toBeDefined();
  });

  it('clickstack_describe_source exposes the sample rate', async () => {
    const output = await call('clickstack_describe_source', {});
    expect(output.source.keyColumns.sampleRate).toBe(
      "SpanAttributes['SampleRate']",
    );
  });
});
