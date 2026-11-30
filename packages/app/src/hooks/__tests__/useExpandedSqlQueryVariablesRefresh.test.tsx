import React from 'react';
import {
  ChartVariable,
  SqlQueryDashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';

import { useExpandedSqlQueryVariables } from '@/hooks/useExpandedSqlQueryVariables';
import { useSqlQueryFilterValues } from '@/hooks/useSqlQueryFilterValues';

const mockQuery = jest.fn();

jest.mock('@/clickhouse', () => ({
  getClickhouseClient: () => ({ query: mockQuery }),
}));
jest.mock('@/source', () => ({
  useSources: () => ({ data: [], isLoading: false }),
}));
jest.mock('@/hooks/useMetadata', () => ({
  useMetadataWithSettings: () => ({}),
}));

const respondWith = (values: string[]) =>
  mockQuery.mockResolvedValue({
    json: async () => ({ data: values.map(value => ({ value })) }),
  });

const regionFilter = (sqlTemplate: string): SqlQueryDashboardFilter => ({
  id: 'region-filter',
  type: 'SQL_QUERY',
  name: 'Region',
  connection: 'conn1',
  sqlTemplate,
  allowAll: true,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
  variableName: 'region',
});

const VARIABLES: ChartVariable[] = [{ name: 'region', values: [], all: true }];
const FIRST_RANGE: [Date, Date] = [new Date(1000), new Date(2000)];
const REFRESHED_RANGE: [Date, Date] = [new Date(61_000), new Date(62_000)];

describe('useExpandedSqlQueryVariables refresh', () => {
  let wrapper: React.ComponentType<{ children: React.ReactNode }>;

  // The filter bar's dropdown and the page's expansion, sharing one cache
  const renderDashboard = (filter: SqlQueryDashboardFilter) =>
    renderHook(
      ({ dateRange }: { dateRange: [Date, Date] }) => {
        const filters = [filter];
        useSqlQueryFilterValues({ filters, dateRange, variables: VARIABLES });
        return useExpandedSqlQueryVariables({
          filters,
          variables: VARIABLES,
          dateRange,
        });
      },
      { wrapper, initialProps: { dateRange: FIRST_RANGE } },
    );

  const expandedValues = (result: {
    current: { variables: ChartVariable[] | undefined };
  }) => result.current.variables?.[0].values;

  beforeEach(() => {
    mockQuery.mockReset();
    respondWith(['east']);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    wrapper = ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  });

  it('refetches options that ignore the time range when the dashboard refreshes', async () => {
    const { result, rerender } = renderDashboard(
      regionFilter('SELECT region FROM regions'),
    );
    await waitFor(() => expect(expandedValues(result)).toEqual(['east']));
    expect(mockQuery).toHaveBeenCalledTimes(1);

    respondWith(['east', 'west']);
    rerender({ dateRange: REFRESHED_RANGE });

    await waitFor(() =>
      expect(expandedValues(result)).toEqual(['east', 'west']),
    );
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it('runs options that read the time range once per refresh', async () => {
    const { result, rerender } = renderDashboard(
      regionFilter('SELECT region FROM regions WHERE $__timeFilter(ts)'),
    );
    await waitFor(() => expect(expandedValues(result)).toEqual(['east']));

    respondWith(['east', 'west']);
    rerender({ dateRange: REFRESHED_RANGE });

    await waitFor(() =>
      expect(expandedValues(result)).toEqual(['east', 'west']),
    );
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it("doesn't refetch for an equal time range", async () => {
    const { result, rerender } = renderDashboard(
      regionFilter('SELECT region FROM regions'),
    );
    await waitFor(() => expect(expandedValues(result)).toEqual(['east']));

    rerender({ dateRange: [new Date(1000), new Date(2000)] });

    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});
