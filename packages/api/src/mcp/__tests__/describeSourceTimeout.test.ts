const mockMetadata = {
  getColumns: jest.fn(),
  getMapKeys: jest.fn(),
  getAllKeyValues: jest.fn(),
};

jest.mock('@/models/source', () => ({}));
jest.mock('@/controllers/sources', () => ({ getSource: jest.fn() }));
jest.mock('@/controllers/connection', () => ({
  getConnectionById: jest.fn(),
}));
jest.mock('@/clickhouse', () => ({ ClickhouseClient: jest.fn() }));
jest.mock('@hyperdx/common-utils/dist/core/metadata', () => ({
  getMetadata: () => mockMetadata,
  tcFromSource: jest.requireActual('@hyperdx/common-utils/dist/core/metadata')
    .tcFromSource,
}));
jest.mock('@/controllers/promql', () => ({
  getPromqlLabelCatalog: jest.fn(),
}));
jest.mock('@/mcp/tools/sources/metricNames', () => ({
  sampleMetricNamesWithLookback: jest.fn(),
}));
jest.mock('@/utils/trimToolResponse', () => ({
  trimToolResponse: (data: unknown) => ({ data, isTrimmed: false }),
}));

import { SourceKind } from '@hyperdx/common-utils/dist/types';
import { fromAny, fromPartial } from '@total-typescript/shoehorn';

import { getConnectionById } from '@/controllers/connection';
import { getPromqlLabelCatalog } from '@/controllers/promql';
import { getSource } from '@/controllers/sources';
import {
  DESCRIBE_BACKSTOP_MS,
  DESCRIBE_TIMEOUT_MS,
  registerDescribeSource,
} from '@/mcp/tools/sources/describeSource';
import { sampleMetricNamesWithLookback } from '@/mcp/tools/sources/metricNames';
import type { ToolResult } from '@/mcp/tools/types';

const COLUMNS = [
  { name: 'Timestamp', type: 'DateTime64(9)' },
  { name: 'ServiceName', type: 'LowCardinality(String)' },
  { name: 'SpanAttributes', type: 'Map(LowCardinality(String), String)' },
];

const traceSource = {
  _id: 'source-1',
  name: 'Traces',
  kind: SourceKind.Trace,
  connection: 'conn-1',
  timestampValueExpression: 'Timestamp',
  from: { databaseName: 'default', tableName: 'otel_traces' },
  toObject() {
    return { ...this };
  },
};

const metricSource = {
  ...traceSource,
  kind: SourceKind.Metric,
  timestampValueExpression: 'TimeUnix',
  from: { databaseName: 'default', tableName: '' },
  metricTables: { gauge: 'otel_metrics_gauge', sum: 'otel_metrics_sum' },
};

const promqlSource = {
  ...traceSource,
  kind: SourceKind.Promql,
  timestampValueExpression: 'timestamp',
  from: { databaseName: 'default', tableName: 'metrics_ts' },
};

const never = () => new Promise<never>(() => {});

const rejectOnAbort = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  });

function getHandler() {
  let handler: ((args: { sourceId: string }) => Promise<ToolResult>) | null =
    null;
  registerDescribeSource(
    fromAny({
      server: {},
      context: { teamId: 'team-1', userId: 'user-1', promqlEnabled: true },
      registerTool: (_name: string, _config: unknown, h: typeof handler) => {
        handler = h;
      },
    }),
  );
  return handler!;
}

async function runWithClock(advanceMs: number) {
  const pending = getHandler()({ sourceId: 'source-1' });
  await jest.advanceTimersByTimeAsync(advanceMs);
  return pending;
}

const parse = (result: ToolResult) => JSON.parse(result.content[0].text);

describe('clickstack_describe_source deadline', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(getSource).mockResolvedValue(fromAny(traceSource));
    jest.mocked(getConnectionById).mockResolvedValue(
      fromPartial({
        host: 'http://localhost:8123',
        username: 'default',
        password: '',
      }),
    );
    mockMetadata.getColumns.mockResolvedValue(COLUMNS);
    mockMetadata.getMapKeys.mockResolvedValue(['http.method']);
    mockMetadata.getAllKeyValues.mockResolvedValue([
      { key: 'ServiceName', value: ['api'] },
    ]);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.resetAllMocks();
  });

  it('returns a complete result when discovery finishes before the deadline', async () => {
    const result = await runWithClock(0);

    expect(result.isError).toBeFalsy();
    const { source } = parse(result);
    expect(source.columns).toHaveLength(COLUMNS.length);
    expect(source.mapAttributeKeys).toEqual({
      SpanAttributes: ['http.method'],
    });
    expect(source.partial).toBeUndefined();
    expect(source.skippedStages).toBeUndefined();
  });

  it('returns columns with skippedStages when sampling is aborted at the deadline', async () => {
    mockMetadata.getMapKeys.mockImplementation(({ signal }) =>
      rejectOnAbort(signal),
    );

    const result = await runWithClock(DESCRIBE_TIMEOUT_MS);

    expect(result.isError).toBeFalsy();
    const { source, usage } = parse(result);
    expect(source.columns).toHaveLength(COLUMNS.length);
    expect(source.partial).toBe(true);
    expect(source.skippedStages).toEqual([
      'mapAttributeKeys',
      'mapAttributeValues',
      'lowCardinalityValues',
    ]);
    expect(usage.lowCardinalityValues).toContain('skipped due to timeout');
  });

  it('flags value sampling that returns some keys after the abort', async () => {
    mockMetadata.getAllKeyValues.mockImplementation(
      ({ signal }) =>
        new Promise(resolve =>
          signal.addEventListener('abort', () =>
            resolve([{ key: 'ServiceName', value: ['api'] }]),
          ),
        ),
    );

    const { source } = parse(await runWithClock(DESCRIBE_TIMEOUT_MS));

    expect(source.lowCardinalityValues).toEqual({ ServiceName: ['api'] });
    expect(source.partial).toBe(true);
    expect(source.skippedStages).toEqual([
      'lowCardinalityValues',
      'mapAttributeValues',
    ]);
  });

  it('keeps stages that finished before the deadline', async () => {
    mockMetadata.getAllKeyValues.mockImplementation(({ signal }) =>
      rejectOnAbort(signal),
    );

    const { source } = parse(await runWithClock(DESCRIBE_TIMEOUT_MS));

    expect(source.mapAttributeKeys).toEqual({
      SpanAttributes: ['http.method'],
    });
    expect(source.partial).toBe(true);
    expect(source.skippedStages).toEqual([
      'lowCardinalityValues',
      'mapAttributeValues',
    ]);
  });

  it('answers from the snapshot at the backstop when a call ignores the signal', async () => {
    mockMetadata.getMapKeys.mockImplementation(never);
    const handler = getHandler();
    let settled = false;
    const pending = handler({ sourceId: 'source-1' }).finally(() => {
      settled = true;
    });

    await jest.advanceTimersByTimeAsync(DESCRIBE_TIMEOUT_MS);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(DESCRIBE_BACKSTOP_MS);

    const result = await pending;
    expect(result.isError).toBeFalsy();
    const { source } = parse(result);
    expect(source.columns).toHaveLength(COLUMNS.length);
    expect(source.partial).toBe(true);
    expect(source.skippedStages).toEqual([
      'mapAttributeKeys',
      'lowCardinalityValues',
      'mapAttributeValues',
    ]);
  });

  it('returns the timeout error only when the column schema never loads', async () => {
    mockMetadata.getColumns.mockImplementation(never);

    const result = await runWithClock(
      DESCRIBE_TIMEOUT_MS + DESCRIBE_BACKSTOP_MS,
    );

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Schema discovery timed out');
  });

  it('rethrows errors raised before the deadline', async () => {
    mockMetadata.getColumns.mockRejectedValue(new Error('connection refused'));

    await expect(getHandler()({ sourceId: 'source-1' })).rejects.toThrow(
      'connection refused',
    );
  });

  it('reports map keys as skipped when only some Map columns finish', async () => {
    mockMetadata.getColumns.mockResolvedValue([
      ...COLUMNS,
      {
        name: 'ResourceAttributes',
        type: 'Map(LowCardinality(String), String)',
      },
    ]);
    mockMetadata.getMapKeys.mockImplementation(({ column, signal }) =>
      column === 'SpanAttributes'
        ? Promise.resolve(['http.method'])
        : rejectOnAbort(signal),
    );

    const { source } = parse(await runWithClock(DESCRIBE_TIMEOUT_MS));

    expect(source.mapAttributeKeys).toEqual({
      SpanAttributes: ['http.method'],
    });
    expect(source.partial).toBe(true);
    expect(source.skippedStages).toContain('mapAttributeKeys');
  });

  it('keeps finished map keys in the backstop snapshot', async () => {
    mockMetadata.getColumns.mockResolvedValue([
      ...COLUMNS,
      {
        name: 'ResourceAttributes',
        type: 'Map(LowCardinality(String), String)',
      },
    ]);
    mockMetadata.getMapKeys.mockImplementation(({ column }) =>
      column === 'SpanAttributes' ? Promise.resolve(['http.method']) : never(),
    );

    const { source } = parse(
      await runWithClock(DESCRIBE_TIMEOUT_MS + DESCRIBE_BACKSTOP_MS),
    );

    expect(source.mapAttributeKeys).toEqual({
      SpanAttributes: ['http.method'],
    });
    expect(source.skippedStages).toContain('mapAttributeKeys');
  });

  it('does not report stages with nothing to sample in the backstop snapshot', async () => {
    mockMetadata.getColumns.mockResolvedValue([
      { name: 'Timestamp', type: 'DateTime64(9)' },
      { name: 'ServiceName', type: 'LowCardinality(String)' },
    ]);
    mockMetadata.getAllKeyValues.mockImplementation(never);

    const { source } = parse(
      await runWithClock(DESCRIBE_TIMEOUT_MS + DESCRIBE_BACKSTOP_MS),
    );

    expect(source.skippedStages).toEqual(['lowCardinalityValues']);
  });

  describe('sampling warnings', () => {
    it('warns and drops the REAL-values hint when column sampling returns nothing', async () => {
      mockMetadata.getAllKeyValues.mockResolvedValue([]);

      const { source, usage } = parse(await runWithClock(0));

      expect(source.lowCardinalityValues).toBeUndefined();
      expect(source.partial).toBeUndefined();
      expect(source.samplingWarnings).toEqual([
        'lowCardinalityValues: no values returned for the last 24 hours',
        'mapAttributeValues: no values returned for the last 24 hours',
      ]);
      expect(usage.lowCardinalityValues).not.toContain('REAL values');
      expect(usage.lowCardinalityValues).toContain('clickstack_table');
    });

    it('reports the error message when value sampling throws', async () => {
      mockMetadata.getAllKeyValues
        .mockRejectedValueOnce(new Error('rollup table missing'))
        .mockResolvedValue([
          { key: "SpanAttributes['http.method']", value: ['GET'] },
        ]);

      const { source } = parse(await runWithClock(0));

      expect(source.samplingWarnings).toEqual([
        'lowCardinalityValues: no values returned for the last 24 hours (rollup table missing)',
      ]);
      expect(source.mapAttributeValues).toEqual({
        "SpanAttributes['http.method']": ['GET'],
      });
    });

    it('reports a timeout as skippedStages, not samplingWarnings', async () => {
      mockMetadata.getAllKeyValues.mockImplementation(
        ({ signal }) =>
          new Promise(resolve =>
            signal.addEventListener('abort', () => resolve([])),
          ),
      );

      const { source } = parse(await runWithClock(DESCRIBE_TIMEOUT_MS));

      expect(source.skippedStages).toContain('lowCardinalityValues');
      expect(source.samplingWarnings).toBeUndefined();
    });

    it('passes metadataMVs from a hydrated Mongoose source as a plain object', async () => {
      const mongoose = jest.requireActual('mongoose');
      const Model = mongoose.model(
        'DescribeSourceHydrationTest',
        new mongoose.Schema({
          kind: String,
          name: String,
          connection: String,
          timestampValueExpression: String,
          from: { databaseName: String, tableName: String },
          metadataMaterializedViews: {
            type: new mongoose.Schema(
              { kvRollupTable: String, granularity: String },
              { _id: false },
            ),
          },
        }),
      );
      const hydrated = Model.hydrate({
        ...traceSource,
        _id: new mongoose.Types.ObjectId(),
        metadataMaterializedViews: {
          kvRollupTable: 'otel_traces_kv_rollup',
          granularity: '1 hour',
        },
      });
      jest.mocked(getSource).mockResolvedValue(hydrated);

      await runWithClock(0);

      // A Mongoose subdocument here makes common-utils' object-hash cache key
      // throw, which silently drops every rollup-backed value.
      const { metadataMVs } = mockMetadata.getAllKeyValues.mock.calls[0][0];
      expect(Object.getPrototypeOf(metadataMVs)).toBe(Object.prototype);
      expect(metadataMVs).toEqual({
        kvRollupTable: 'otel_traces_kv_rollup',
        granularity: '1 hour',
      });
    });
  });

  describe('metric sources', () => {
    beforeEach(() => {
      jest.mocked(getSource).mockResolvedValue(fromAny(metricSource));
      mockMetadata.getColumns.mockResolvedValue([
        { name: 'TimeUnix', type: 'DateTime64(9)' },
        { name: 'MetricName', type: 'LowCardinality(String)' },
      ]);
    });

    it('returns metric names when sampling finishes', async () => {
      jest
        .mocked(sampleMetricNamesWithLookback)
        .mockResolvedValue([{ name: 'cpu.usage' }]);

      const { source } = parse(await runWithClock(0));

      expect(source.metricNames).toEqual({
        gauge: [{ name: 'cpu.usage' }],
        sum: [{ name: 'cpu.usage' }],
      });
      expect(source.partial).toBeUndefined();
    });

    it('reports metricNames as skipped when one kind is cut short', async () => {
      jest
        .mocked(sampleMetricNamesWithLookback)
        .mockImplementation(({ tableName, signal }) =>
          tableName === 'otel_metrics_gauge'
            ? Promise.resolve([{ name: 'cpu.usage' }])
            : rejectOnAbort(signal),
        );

      const { source } = parse(await runWithClock(DESCRIBE_TIMEOUT_MS));

      expect(source.metricNames).toEqual({ gauge: [{ name: 'cpu.usage' }] });
      expect(source.partial).toBe(true);
      expect(source.skippedStages).toEqual(['metricNames']);
    });

    it('reports metricNames as skipped when an aborted lookback returns no names', async () => {
      jest
        .mocked(sampleMetricNamesWithLookback)
        .mockImplementation(
          ({ signal }) =>
            new Promise(resolve =>
              signal.addEventListener('abort', () => resolve([])),
            ),
        );

      const { source } = parse(await runWithClock(DESCRIBE_TIMEOUT_MS));

      expect(source.metricNames).toBeUndefined();
      expect(source.partial).toBe(true);
      expect(source.skippedStages).toEqual(['metricNames']);
    });

    it('lists metricNames in the backstop snapshot when sampling hangs', async () => {
      jest.mocked(sampleMetricNamesWithLookback).mockImplementation(never);

      const { source } = parse(
        await runWithClock(DESCRIBE_TIMEOUT_MS + DESCRIBE_BACKSTOP_MS),
      );

      expect(source.partial).toBe(true);
      expect(source.skippedStages).toEqual(['metricNames']);
    });
  });

  describe('otelKeys usage hint', () => {
    it('lists current and legacy HTTP keys for trace sources', async () => {
      const { usage } = parse(await runWithClock(0));

      expect(usage.otelKeys).toContain('http.request.method');
      expect(usage.otelKeys).toContain('http.method');
      expect(usage.otelKeys).toContain("has(Events.Name, 'exception')");
    });

    it('covers severity, event names and session keys for log sources', async () => {
      jest
        .mocked(getSource)
        .mockResolvedValue(fromAny({ ...traceSource, kind: SourceKind.Log }));

      const { usage } = parse(await runWithClock(0));

      expect(usage.otelKeys).toContain('SeverityNumber >= 17');
      expect(usage.otelKeys).toContain('browser.navigation');
      expect(usage.otelKeys).toContain("ResourceAttributes['rum.sessionId']");
      expect(usage.otelKeys).toContain("LogAttributes['session.id']");
    });

    it('is omitted for metric sources', async () => {
      jest.mocked(getSource).mockResolvedValue(fromAny(metricSource));
      jest.mocked(sampleMetricNamesWithLookback).mockResolvedValue([]);

      const { usage } = parse(await runWithClock(0));

      expect(usage.otelKeys).toBeUndefined();
    });
  });

  describe('PromQL sources', () => {
    beforeEach(() => {
      jest
        .mocked(getSource)
        // @ts-expect-error mock source only has the fields describe_source reads
        .mockResolvedValue(promqlSource);
    });

    it('looks the connection up through the MCP connection helper', async () => {
      jest.mocked(getPromqlLabelCatalog).mockResolvedValue({
        backend: 'clickhouse',
        labelNames: [],
        metricNames: [],
      });

      await runWithClock(0);

      const { getConnection } = jest.mocked(getPromqlLabelCatalog).mock
        .calls[0][0];
      await getConnection!('conn-1', { selectPassword: true });
      expect(getConnectionById).toHaveBeenCalledWith('team-1', 'conn-1', true);
    });

    it('aborts the label lookup at the deadline', async () => {
      jest
        .mocked(getPromqlLabelCatalog)
        .mockImplementation(({ signal }) => rejectOnAbort(signal!));

      const result = await runWithClock(DESCRIBE_TIMEOUT_MS);

      expect(result.isError).toBeFalsy();
      const output = parse(result);
      expect(output.partial).toBe(true);
      expect(output.source.config).toMatchObject({ kind: SourceKind.Promql });
    });

    it('returns the source config at the backstop when the lookup hangs', async () => {
      jest.mocked(getPromqlLabelCatalog).mockImplementation(never);

      const result = await runWithClock(
        DESCRIBE_TIMEOUT_MS + DESCRIBE_BACKSTOP_MS,
      );

      expect(result.isError).toBeFalsy();
      const output = parse(result);
      expect(output.partial).toBe(true);
      expect(output.error).toContain('timed out');
      expect(output.source.config).toMatchObject({ kind: SourceKind.Promql });
    });
  });
});
