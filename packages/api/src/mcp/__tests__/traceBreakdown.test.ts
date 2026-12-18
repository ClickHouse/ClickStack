const mockQuery = jest.fn();
const mockGetMcpSource = jest.fn();
const mockGetMcpClickhouseClient = jest.fn();
const mockInclusiveTimeFilter = jest.fn();

jest.mock('@/mcp/utils/sources', () => ({
  getMcpSource: (...args: unknown[]) => mockGetMcpSource(...args),
}));

jest.mock('@/mcp/utils/clickhouse', () => {
  const actual = jest.requireActual('@/mcp/utils/clickhouse');
  return {
    ...actual,
    getMcpClickhouseClient: (...args: unknown[]) =>
      mockGetMcpClickhouseClient(...args),
  };
});

jest.mock('@/mcp/tools/trace/shared', () => {
  const actual = jest.requireActual('@/mcp/tools/trace/shared');
  return {
    ...actual,
    inclusiveTimeFilter: (...args: unknown[]) =>
      mockInclusiveTimeFilter(...args),
  };
});

import { SourceKind } from '@hyperdx/common-utils/dist/types';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { registerTraceBreakdown } from '@/mcp/tools/trace/breakdown';
import type { McpContext, RegisterToolFn, ToolResult } from '@/mcp/tools/types';

type Handler = Parameters<RegisterToolFn>[2];

function buildHandler(): Handler {
  let captured: Handler | undefined;
  const registerTool: RegisterToolFn = (_name, _config, handler) => {
    captured = handler;
  };
  const context: McpContext = { teamId: 'team-1', userId: 'user-1' };
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerTraceBreakdown({ server, context, registerTool });
  if (!captured) throw new Error('handler was not registered');
  return captured;
}

function textOf(result: ToolResult): string {
  const item = result.content[0];
  if (!item || item.type !== 'text') {
    throw new Error('expected text content');
  }
  return item.text;
}

const TRACE_SOURCE = {
  _id: 'source-1',
  kind: SourceKind.Trace,
  from: { databaseName: 'otel', tableName: 'traces' },
  traceIdExpression: 'TraceId',
  spanNameExpression: 'SpanName',
  serviceNameExpression: 'ServiceName',
  durationExpression: 'Duration',
  durationPrecision: 9,
  timestampValueExpression: 'Timestamp',
  connection: { toString: () => 'conn-1' },
  querySettings: [],
};

describe('clickstack_trace_top_time_consuming_ops', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetMcpSource.mockResolvedValue(TRACE_SOURCE);
    mockGetMcpClickhouseClient.mockResolvedValue({ query: mockQuery });
    mockInclusiveTimeFilter.mockResolvedValue({
      sql: 'Timestamp >= fromUnixTimestamp64Nano(0)',
      params: {},
    });
  });

  it('computes grandTotalTimeMs and shareOfTotalTime across all matching operations when topN truncates rows', async () => {
    const allOperations = [
      {
        service: 'svc-a',
        operation: 'op-a',
        total_time_ms: 60,
        calls: 3,
        in_parents: 2,
        p50_ms: 20,
        p99_ms: 30,
      },
      {
        service: 'svc-b',
        operation: 'op-b',
        total_time_ms: 40,
        calls: 2,
        in_parents: 2,
        p50_ms: 20,
        p99_ms: 25,
      },
    ];
    const allOpsTotalMs = allOperations.reduce(
      (sum, row) => sum + row.total_time_ms,
      0,
    );

    mockQuery.mockImplementation(
      async ({
        query,
        query_params,
      }: {
        query: string;
        query_params: { topN: number };
      }) => {
        const selectsGrandTotal = /grand_total_time_ms\b/.test(query);
        const limited = allOperations
          .slice(0, query_params.topN)
          .map(row =>
            selectsGrandTotal
              ? { ...row, grand_total_time_ms: String(allOpsTotalMs) }
              : row,
          );
        return { json: async () => ({ data: limited }) };
      },
    );

    const handler = buildHandler();
    const result = await handler({
      sourceId: 'source-1',
      parentFilter: "ServiceName = 'api' AND SpanName = 'GET /orders'",
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-01T01:00:00.000Z',
      topN: 1,
    });

    expect(result.isError).toBeFalsy();
    const output = JSON.parse(textOf(result));

    expect(mockQuery).toHaveBeenCalledTimes(1);
    const executedSql = String(mockQuery.mock.calls[0][0].query);
    expect(executedSql).toMatch(
      /sum\(sum\(Duration\)\) OVER \(\) \/ \{divisor:Float64\} AS grand_total_time_ms/,
    );

    expect(output.summary.operationsReturned).toBe(1);
    expect(output.summary.grandTotalTimeMs).toBe(100);
    expect(output.operations).toHaveLength(1);
    expect(output.operations[0].operation).toBe('op-a');
    expect(output.operations[0].shareOfTotalTime).toBeCloseTo(0.6);
  });

  it('returns grandTotalTimeMs 0 and empty operations when no rows match', async () => {
    mockQuery.mockResolvedValue({ json: async () => ({ data: [] }) });

    const handler = buildHandler();
    const result = await handler({
      sourceId: 'source-1',
      parentFilter: "ServiceName = 'api' AND SpanName = 'GET /orders'",
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-01T01:00:00.000Z',
      topN: 5,
    });

    expect(result.isError).toBeFalsy();
    const output = JSON.parse(textOf(result));
    expect(output.summary.grandTotalTimeMs).toBe(0);
    expect(output.operations).toEqual([]);
  });

  it('returns shareOfTotalTime 0 when grandTotalTimeMs is 0', async () => {
    mockQuery.mockResolvedValue({
      json: async () => ({
        data: [
          {
            service: 'svc-a',
            operation: 'op-a',
            total_time_ms: 0,
            grand_total_time_ms: 0,
            calls: 1,
            in_parents: 1,
            p50_ms: 0,
            p99_ms: 0,
          },
        ],
      }),
    });

    const handler = buildHandler();
    const result = await handler({
      sourceId: 'source-1',
      parentFilter: "ServiceName = 'api' AND SpanName = 'GET /orders'",
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-01T01:00:00.000Z',
      topN: 5,
    });

    expect(result.isError).toBeFalsy();
    const output = JSON.parse(textOf(result));
    expect(output.summary.grandTotalTimeMs).toBe(0);
    expect(output.operations[0].shareOfTotalTime).toBe(0);
  });
});
