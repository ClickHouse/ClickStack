import React from 'react';
import { ClickHouseQueryError } from '@hyperdx/common-utils/dist/clickhouse';
import {
  BroadcastFilter,
  ChartVariable,
  SourceKind,
  SqlQueryDashboardFilter,
  TSource,
} from '@hyperdx/common-utils/dist/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';

import { useSqlQueryFilterValues } from '@/hooks/useSqlQueryFilterValues';

const mockQuery = jest.fn();
const mockRenderSourceFiltersToSql = jest.fn();
const mockIsKvItemsScopeError = jest.fn();
let mockSources: { data?: TSource[]; isLoading: boolean } = {
  data: [],
  isLoading: false,
};

jest.mock('@/clickhouse', () => ({
  getClickhouseClient: () => ({ query: mockQuery }),
}));
jest.mock('@/source', () => ({
  useSources: () => mockSources,
}));
jest.mock('@/hooks/useMetadata', () => ({
  useMetadataWithSettings: () => ({}),
}));
jest.mock('@hyperdx/common-utils/dist/core/renderChartConfig', () => ({
  renderSourceFiltersToSql: (...args: unknown[]) =>
    mockRenderSourceFiltersToSql(...args),
  isKvItemsScopeError: (...args: unknown[]) => mockIsKvItemsScopeError(...args),
}));

const logs: TSource = {
  id: 'logs',
  name: 'Logs',
  kind: SourceKind.Log,
  connection: 'conn1',
  from: { databaseName: 'default', tableName: 'otel_logs' },
  timestampValueExpression: 'Timestamp',
  defaultTableSelectExpression: '',
};

const respondWith = (rows: { value: string | null }[]) =>
  mockQuery.mockResolvedValue({ json: async () => ({ data: rows }) });

const filter = (
  overrides: Partial<SqlQueryDashboardFilter> = {},
): SqlQueryDashboardFilter => ({
  id: 'sql1',
  type: 'SQL_QUERY',
  name: 'Environment',
  connection: 'conn1',
  sqlTemplate: 'SELECT env FROM envs WHERE $__timeFilter(ts)',
  isBroadcastEnabled: false,
  isVariableEnabled: true,
  variableName: 'env',
  ...overrides,
});

const cloud = (values: string[]): ChartVariable => ({
  name: 'cloud',
  expression: 'cloud',
  values,
});

const DATE_RANGE: [Date, Date] = [new Date(1000), new Date(2000)];

describe('useSqlQueryFilterValues', () => {
  let wrapper: React.ComponentType<{ children: React.ReactNode }>;

  const renderFilters = (
    filters: SqlQueryDashboardFilter[],
    variables?: ChartVariable[],
    getDashboardFilters?: (sourceId: string) => BroadcastFilter[],
  ) =>
    renderHook(
      () =>
        useSqlQueryFilterValues({
          filters,
          dateRange: DATE_RANGE,
          variables,
          getDashboardFilters,
        }),
      { wrapper },
    );

  beforeEach(() => {
    mockSources = { data: [logs], isLoading: false };
    mockRenderSourceFiltersToSql.mockReset();
    mockIsKvItemsScopeError.mockReset().mockResolvedValue(false);
    mockQuery.mockReset();
    respondWith([{ value: 'prod' }, { value: 'dev' }]);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, retryDelay: 0 } },
    });
    wrapper = ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  });

  it("runs the wrapped query on the filter's connection", async () => {
    const { result } = renderFilters([filter()], []);

    await waitFor(() => expect(result.current.isFetching).toBe(false));

    expect(result.current.data.get('sql1')).toEqual({
      values: ['prod', 'dev'],
      isLoading: false,
    });
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [args] = mockQuery.mock.calls[0];
    expect(args.connectionId).toBe('conn1');
    expect(args.query).toMatch(
      /^SELECT DISTINCT toString\(tupleElement\(tuple\(\*\)/,
    );
    expect(args.query).toContain('{startDateMilliseconds:Int64}');
    expect(args.query_params).toEqual({
      startDateMilliseconds: 1000,
      endDateMilliseconds: 2000,
    });
    expect(args.clickhouse_settings.max_execution_time).toBeGreaterThan(0);
    expect(args.clickhouse_settings.timeout_overflow_mode).toBe('break');
  });

  it('flags values from a request that took the whole time limit', async () => {
    let now = 0;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    mockQuery.mockImplementation(async () => {
      now += 30_100;
      return { json: async () => ({ data: [{ value: 'prod' }] }) };
    });
    const { result } = renderFilters([filter()], []);

    await waitFor(() => expect(result.current.isFetching).toBe(false));
    clock.mockRestore();

    expect(result.current.data.get('sql1')).toEqual({
      values: ['prod'],
      isLoading: false,
      isCutOff: true,
    });
  });

  it('does not re-run a query that ignores the time range when it changes', async () => {
    const filters = [filter({ sqlTemplate: 'SELECT env FROM envs' })];
    const { result, rerender } = renderHook(
      ({ dateRange }: { dateRange: [Date, Date] }) =>
        useSqlQueryFilterValues({ filters, dateRange, variables: [] }),
      { wrapper, initialProps: { dateRange: DATE_RANGE } },
    );
    await waitFor(() => expect(result.current.isFetching).toBe(false));

    rerender({ dateRange: [new Date(5000), new Date(6000)] });
    await waitFor(() => expect(result.current.isFetching).toBe(false));

    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][0].query_params).toEqual({});
  });

  it("expands other filters' selections into the query", async () => {
    const { result } = renderFilters(
      [
        filter({
          sqlTemplate: 'SELECT env FROM envs WHERE $__filter(c, $cloud)',
        }),
      ],
      [cloud(['aws'])],
    );

    await waitFor(() => expect(result.current.isFetching).toBe(false));

    expect(mockQuery.mock.calls[0][0].query).toContain("c IN ('aws')");
  });

  it('reports a template that cannot expand without running it', async () => {
    const { result } = renderFilters(
      [filter({ sqlTemplate: 'SELECT env FROM $__sourceTable' })],
      [],
    );

    expect(result.current.erroredFilterIds).toEqual(new Set(['sql1']));
    expect(result.current.filterErrorMessages.get('sql1')).toMatch(
      /no source is selected/,
    );
    expect(result.current.data.get('sql1')).toEqual({
      values: [],
      isLoading: false,
    });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  describe('with a source', () => {
    it("expands $__sourceTable to the source's table", async () => {
      const { result } = renderFilters(
        [
          filter({
            source: 'logs',
            sqlTemplate: 'SELECT 1 FROM $__sourceTable',
          }),
        ],
        [],
      );

      await waitFor(() => expect(result.current.isFetching).toBe(false));

      expect(mockQuery.mock.calls[0][0].query).toMatch(/default.*otel_logs/);
      expect(mockRenderSourceFiltersToSql).not.toHaveBeenCalled();
    });

    it("expands $__filters to the dashboard's selections for the source", async () => {
      mockRenderSourceFiltersToSql.mockResolvedValue("(ServiceName = 'api')");
      const selections: BroadcastFilter[] = [
        { type: 'sql', condition: "ServiceName IN ('api')" },
        { type: 'promql', condition: 'job="api"' },
      ];
      const getDashboardFilters = jest.fn(() => selections);

      const { result } = renderFilters(
        [
          filter({
            source: 'logs',
            sqlTemplate: 'SELECT 1 FROM $__sourceTable WHERE $__filters',
          }),
        ],
        [],
        getDashboardFilters,
      );

      await waitFor(() => expect(result.current.isFetching).toBe(false));

      expect(getDashboardFilters).toHaveBeenCalledWith('logs');
      expect(mockRenderSourceFiltersToSql).toHaveBeenCalledWith(
        expect.objectContaining({ source: logs, filters: [selections[0]] }),
      );
      expect(mockQuery.mock.calls[0][0].query).toContain(
        "(ServiceName = 'api')",
      );
    });

    it('re-expands $__filters without the KV items rewrite when its column is out of scope', async () => {
      mockRenderSourceFiltersToSql
        .mockResolvedValueOnce("(has(`LogAttributeItems`, 'k=v'))")
        .mockResolvedValueOnce("(LogAttributes['k'] = 'v')");
      mockIsKvItemsScopeError.mockResolvedValue(true);
      mockQuery
        .mockRejectedValueOnce(
          new ClickHouseQueryError(
            'Unknown expression or function identifier `LogAttributeItems`',
            'SELECT',
          ),
        )
        .mockResolvedValueOnce({
          json: async () => ({ data: [{ value: 'v' }] }),
        });

      const { result } = renderFilters(
        [
          filter({
            source: 'logs',
            sqlTemplate:
              'SELECT 1 FROM (SELECT * FROM $__sourceTable) WHERE $__filters',
          }),
        ],
        [],
        () => [{ type: 'sql', condition: "LogAttributes['k'] = 'v'" }],
      );

      await waitFor(() => expect(result.current.isFetching).toBe(false));

      expect(result.current.isError).toBe(false);
      expect(result.current.data.get('sql1')?.values).toEqual(['v']);
      expect(mockQuery).toHaveBeenCalledTimes(2);
      expect(mockQuery.mock.calls[1][0].query).toContain(
        "(LogAttributes['k'] = 'v')",
      );
      expect(mockRenderSourceFiltersToSql).toHaveBeenLastCalledWith(
        expect.objectContaining({
          options: { filtersKvItemsRewrite: false },
        }),
      );
    });

    it('waits for the sources to load', () => {
      mockSources = { data: undefined, isLoading: true };

      const { result } = renderFilters([filter({ source: 'logs' })], []);

      expect(result.current.isLoading).toBe(true);
      expect(result.current.data.get('sql1')).toEqual({
        values: [],
        isLoading: true,
      });
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it("reports a source that isn't on the filter's connection", () => {
      const { result } = renderFilters(
        [filter({ connection: 'conn2', source: 'logs' })],
        [],
      );

      expect(result.current.filterErrorMessages.get('sql1')).toBe(
        "Source Logs is not on the filter's connection",
      );
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('reports a source that no longer exists', () => {
      const { result } = renderFilters([filter({ source: 'deleted' })], []);

      expect(result.current.filterErrorMessages.get('sql1')).toBe(
        'Source deleted not found',
      );
      expect(mockQuery).not.toHaveBeenCalled();
    });
  });

  it('reports a failed query with its error message', async () => {
    mockQuery.mockRejectedValue(new Error('Unknown table default.envs'));

    const { result } = renderFilters([filter()], []);

    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(result.current.filterErrorMessages.get('sql1')).toBe(
      'Unknown table default.envs',
    );
  });

  it('does not retry a query ClickHouse rejected', async () => {
    mockQuery.mockRejectedValue(
      new ClickHouseQueryError('Syntax error', 'SELECT'),
    );

    const { result } = renderFilters([filter()], []);

    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('retries a transport failure once', async () => {
    mockQuery.mockRejectedValue(new Error('Failed to fetch'));

    const { result } = renderFilters([filter()], []);

    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(mockQuery).toHaveBeenCalledTimes(2);
  });
});
