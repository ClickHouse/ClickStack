import React from 'react';
import {
  ChartVariable,
  DashboardFilter,
  PromqlLabelDashboardFilter,
  QueryExpressionDashboardFilter,
  SqlQueryDashboardFilter,
  StaticListDashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';

import {
  getUnavailableVariablesMessage,
  getVariableWarningsMessage,
} from '@/hooks/allOptionsOutcomes';
import { useExpandedSqlQueryVariables } from '@/hooks/useExpandedSqlQueryVariables';
import { useSqlQueryFilterValues } from '@/hooks/useSqlQueryFilterValues';

const mockQuery = jest.fn();

jest.mock('@/hooks/useSqlQueryFilterValues', () => ({
  useSqlQueryFilterValues: jest.fn(),
}));
jest.mock('@/clickhouse', () => ({
  getClickhouseClient: () => ({ query: mockQuery }),
}));
jest.mock('@/source', () => ({
  useSources: () => ({ data: [], isLoading: false }),
}));
jest.mock('@/hooks/useMetadata', () => ({
  useMetadataWithSettings: () => ({}),
}));

const mockValues = jest.mocked(useSqlQueryFilterValues);
const { useSqlQueryFilterValues: realUseSqlQueryFilterValues } =
  jest.requireActual<typeof import('@/hooks/useSqlQueryFilterValues')>(
    '@/hooks/useSqlQueryFilterValues',
  );

const sqlFilter = (
  id: string,
  name: string,
  sqlTemplate: string,
): SqlQueryDashboardFilter => ({
  id,
  type: 'SQL_QUERY',
  name,
  connection: 'conn1',
  sqlTemplate,
  allowAll: true,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
  variableName: name.toLowerCase(),
});

const regionFilter = sqlFilter(
  'region-filter',
  'Region',
  'SELECT region FROM regions',
);
const zoneFilter = sqlFilter(
  'zone-filter',
  'Zone',
  'SELECT zone FROM zones WHERE $__filter(region, $region)',
);

const staticFilter: StaticListDashboardFilter = {
  id: 'env-filter',
  type: 'STATIC_LIST',
  name: 'Environment',
  options: ['prod', 'dev'],
  allowAll: true,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
  variableName: 'env',
};

const all = (name: string): ChartVariable => ({ name, values: [], all: true });
const allRegion = all('region');

type Response =
  | { values: string[]; isLoading: boolean; isCutOff?: boolean }
  | { error: string };

/** Each filter's response to the variables its query ran with. */
let responders: Record<
  string,
  (variables: ChartVariable[] | undefined) => Response
>;

const valuesOf = (variables: ChartVariable[] | undefined, name: string) =>
  variables?.find(variable => variable.name === name)?.values ?? [];

const loaded = (values: string[]): Response => ({ values, isLoading: false });

const render = (
  variables: ChartVariable[],
  {
    filters = [regionFilter, staticFilter],
    unresolvedReferenceVariablesByFilterId,
  }: {
    filters?: DashboardFilter[];
    unresolvedReferenceVariablesByFilterId?: ReadonlyMap<string, string[]>;
  } = {},
) =>
  renderHook(() =>
    useExpandedSqlQueryVariables({
      filters,
      unresolvedReferenceVariablesByFilterId,
      variables,
      dateRange: [new Date(0), new Date(1000)],
    }),
  ).result.current;

describe('useExpandedSqlQueryVariables', () => {
  beforeEach(() => {
    responders = {};
    mockValues.mockReset();
    mockValues.mockImplementation(call => {
      const data = new Map<
        string,
        { values: string[]; isLoading: boolean; isCutOff?: boolean }
      >();
      const filterErrorMessages = new Map<string, string>();
      for (const filter of call.filters) {
        const response = responders[filter.id]?.(call.variables);
        if (!response) continue;
        if ('error' in response) {
          filterErrorMessages.set(filter.id, response.error);
          data.set(filter.id, { values: [], isLoading: false });
        } else {
          data.set(filter.id, response);
        }
      }
      return {
        data,
        erroredFilterIds: new Set(filterErrorMessages.keys()),
        filterErrorMessages,
        isLoading: false,
        isFetching: false,
        isError: filterErrorMessages.size > 0,
      };
    });
  });

  it('expands "All" on a SQL query filter with its loaded options, sorted', () => {
    responders[regionFilter.id] = () => loaded(['us-west', 'eu-west']);

    const { variables, unavailableVariables } = render([allRegion]);

    expect(variables).toEqual([
      { name: 'region', values: ['eu-west', 'us-west'], all: true },
    ]);
    expect(unavailableVariables.size).toBe(0);
  });

  it('warns about "All" expanded from a cut-off options list', () => {
    responders[regionFilter.id] = () => ({
      values: ['eu-west'],
      isLoading: false,
      isCutOff: true,
    });

    const { variables, unavailableVariables, variableWarnings } = render([
      allRegion,
    ]);

    expect(variables).toEqual([
      { name: 'region', values: ['eu-west'], all: true },
    ]);
    expect(unavailableVariables.size).toBe(0);
    expect(variableWarnings.get('region')).toBe(
      '"All" on Region may be missing options: its options query stopped after 30 s.',
    );
  });

  it('queries only SQL query filters with "All" selected', () => {
    render([
      { name: 'region', values: ['eu-west'] },
      { name: 'env', values: ['dev', 'prod'], all: true },
    ]);

    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ filters: [] }),
    );
  });

  it('marks the variable loading until its options arrive', () => {
    responders[regionFilter.id] = () => ({ values: [], isLoading: true });

    const { variables, unavailableVariables } = render([allRegion]);

    expect(variables).toEqual([allRegion]);
    expect(unavailableVariables.get('region')).toEqual({
      isLoading: true,
      message: 'Loading the options for Region…',
    });
  });

  it('reports a failed options query', () => {
    responders[regionFilter.id] = () => ({ error: 'Unknown table' });

    const { unavailableVariables } = render([allRegion]);

    expect(unavailableVariables.get('region')).toEqual({
      isLoading: false,
      message: "Couldn't load the options for Region: Unknown table",
    });
  });

  it('refuses to expand more than 1,000 options', () => {
    responders[regionFilter.id] = () =>
      loaded(Array.from({ length: 1001 }, (_, i) => `r${i}`));

    const { variables, unavailableVariables } = render([allRegion]);

    expect(variables).toEqual([allRegion]);
    expect(unavailableVariables.get('region')?.message).toContain(
      'covers more than 1,000 options',
    );
  });

  it('refuses to expand an options query that returned no rows', () => {
    responders[regionFilter.id] = () => loaded([]);

    const { variables, unavailableVariables, variableWarnings } = render([
      allRegion,
    ]);

    expect(variables).toEqual([allRegion]);
    expect(unavailableVariables.get('region')).toEqual({
      isLoading: false,
      message: '"All" on Region has no options: its query returned no rows.',
    });
    expect(
      getUnavailableVariablesMessage([allRegion], unavailableVariables),
    ).toBe('"All" on Region has no options: its query returned no rows.');
    expect(variableWarnings.size).toBe(0);
  });

  it('refuses to expand a cut-off options query that returned no rows', () => {
    responders[regionFilter.id] = () => ({
      values: [],
      isLoading: false,
      isCutOff: true,
    });

    const { unavailableVariables, variableWarnings } = render([allRegion]);

    expect(unavailableVariables.get('region')?.message).toBe(
      '"All" on Region has no options: its query stopped after 30 s before returning any.',
    );
    expect(variableWarnings.size).toBe(0);
  });

  it('waits on an unselected connection variable without querying', () => {
    const { unavailableVariables } = render([allRegion], {
      unresolvedReferenceVariablesByFilterId: new Map([
        [regionFilter.id, ['conn']],
      ]),
    });

    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ filters: [] }),
    );
    expect(unavailableVariables.get('region')).toEqual({
      isLoading: false,
      message: 'Select a value for $conn to load the options for Region.',
    });
  });

  // The real values hook, with the filter bar's dropdown and the page's
  // expansion sharing one cache
  describe('on dashboard refresh', () => {
    const respondWith = (values: string[]) =>
      mockQuery.mockResolvedValue({
        json: async () => ({ data: values.map(value => ({ value })) }),
      });

    const firstRange: [Date, Date] = [new Date(1000), new Date(2000)];
    const refreshedRange: [Date, Date] = [new Date(61_000), new Date(62_000)];

    let wrapper: React.ComponentType<{ children: React.ReactNode }>;

    type DashboardProps = {
      dateRange: [Date, Date];
      variables?: ChartVariable[];
    };

    const renderDashboard = (
      sqlTemplate: string,
      variables: ChartVariable[] = [allRegion],
    ) => {
      const filters = [{ ...regionFilter, sqlTemplate }];
      const initialProps: DashboardProps = { dateRange: firstRange };
      return renderHook(
        (props: DashboardProps) => {
          const current = props.variables ?? variables;
          useSqlQueryFilterValues({
            filters,
            dateRange: props.dateRange,
            variables: current,
          });
          return useExpandedSqlQueryVariables({
            filters,
            variables: current,
            dateRange: props.dateRange,
          });
        },
        { wrapper, initialProps },
      );
    };

    // Holds the next options query open until `respond` is called
    const deferNextResponse = () => {
      let respond: (values: string[]) => void = () => {};
      mockQuery.mockReturnValueOnce(
        new Promise(resolve => {
          respond = values =>
            resolve({
              json: async () => ({ data: values.map(value => ({ value })) }),
            });
        }),
      );
      return (values: string[]) => respond(values);
    };

    const expandedValues = (result: {
      current: { variables: ChartVariable[] | undefined };
    }) => result.current.variables?.[0].values;

    beforeEach(() => {
      mockValues.mockImplementation(realUseSqlQueryFilterValues);
      mockQuery.mockReset();
      respondWith(['east']);
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      wrapper = ({ children }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      );
    });

    it('refetches options that ignore the time range', async () => {
      const { result, rerender } = renderDashboard(
        'SELECT region FROM regions',
      );
      await waitFor(() => expect(expandedValues(result)).toEqual(['east']));
      expect(mockQuery).toHaveBeenCalledTimes(1);

      respondWith(['east', 'west']);
      rerender({ dateRange: refreshedRange });

      await waitFor(() =>
        expect(expandedValues(result)).toEqual(['east', 'west']),
      );
      expect(mockQuery).toHaveBeenCalledTimes(2);
    });

    it('runs options that read the time range once per refresh', async () => {
      const { result, rerender } = renderDashboard(
        'SELECT region FROM regions WHERE $__timeFilter(ts)',
      );
      await waitFor(() => expect(expandedValues(result)).toEqual(['east']));

      respondWith(['east', 'west']);
      rerender({ dateRange: refreshedRange });

      await waitFor(() =>
        expect(expandedValues(result)).toEqual(['east', 'west']),
      );
      expect(mockQuery).toHaveBeenCalledTimes(2);
    });

    it.each([false, true])(
      'refreshes a temporarily blocked dependent (reads time range: %s)',
      async readsTimeRange => {
        const filters = [
          {
            ...regionFilter,
            sqlTemplate: 'SELECT region FROM regions WHERE $__timeFilter(ts)',
          },
          {
            ...zoneFilter,
            sqlTemplate:
              zoneFilter.sqlTemplate +
              (readsTimeRange ? ' AND $__timeFilter(ts)' : ''),
          },
        ];
        const variables = [allRegion, all('zone')];
        let zoneOptions = ['eu-1'];
        mockQuery.mockImplementation(async ({ query }: { query: string }) => ({
          json: async () => ({
            data: (query.includes('FROM regions') ? ['eu'] : zoneOptions).map(
              value => ({ value }),
            ),
          }),
        }));
        const { result, rerender } = renderHook(
          ({ dateRange }: DashboardProps) => {
            const expanded = useExpandedSqlQueryVariables({
              filters,
              variables,
              dateRange,
            });
            useSqlQueryFilterValues({
              filters: filters.filter(
                filter => !expanded.unavailableByFilterId.has(filter.id),
              ),
              variables: expanded.variables,
              dateRange,
            });
            return expanded;
          },
          { wrapper, initialProps: { dateRange: firstRange } },
        );
        await waitFor(() =>
          expect(result.current.variables?.[1].values).toEqual(['eu-1']),
        );
        expect(mockQuery).toHaveBeenCalledTimes(2);

        zoneOptions = ['eu-1', 'eu-2'];
        rerender({ dateRange: refreshedRange });

        await waitFor(() =>
          expect(result.current.variables?.[1].values).toEqual(zoneOptions),
        );
        expect(mockQuery).toHaveBeenCalledTimes(4);

        zoneOptions = ['eu-1', 'eu-2', 'eu-3'];
        rerender({ dateRange: [new Date(121_000), new Date(122_000)] });

        await waitFor(() =>
          expect(result.current.variables?.[1].values).toEqual(zoneOptions),
        );
        expect(mockQuery).toHaveBeenCalledTimes(6);
      },
    );

    it('expands once a refresh returns options after none', async () => {
      respondWith([]);
      const { result, rerender } = renderDashboard(
        'SELECT region FROM regions WHERE $__timeFilter(ts)',
      );
      await waitFor(() =>
        expect(result.current.unavailableVariables.get('region')?.message).toBe(
          '"All" on Region has no options: its query returned no rows.',
        ),
      );

      respondWith(['east']);
      rerender({ dateRange: refreshedRange });

      await waitFor(() => expect(expandedValues(result)).toEqual(['east']));
      expect(result.current.unavailableVariables.size).toBe(0);
    });

    it("doesn't refetch for an equal time range", async () => {
      const { result, rerender } = renderDashboard(
        'SELECT region FROM regions',
      );
      await waitFor(() => expect(expandedValues(result)).toEqual(['east']));

      rerender({ dateRange: [new Date(1000), new Date(2000)] });

      expect(mockQuery).toHaveBeenCalledTimes(1);
    });

    it('waits for new options when a variable the query uses changes', async () => {
      const cloud = (value: string): ChartVariable => ({
        name: 'cloud',
        values: [value],
      });
      const { result, rerender } = renderDashboard(
        'SELECT region FROM regions WHERE $__filter(cloud, $cloud)',
        [allRegion, cloud('aws')],
      );
      await waitFor(() => expect(expandedValues(result)).toEqual(['east']));

      const respond = deferNextResponse();
      rerender({ dateRange: firstRange, variables: [allRegion, cloud('gcp')] });

      await waitFor(() =>
        expect(result.current.unavailableVariables.get('region')).toEqual({
          isLoading: true,
          message: 'Loading the options for Region…',
        }),
      );
      expect(expandedValues(result)).toEqual([]);

      respond(['west']);
      await waitFor(() => expect(expandedValues(result)).toEqual(['west']));
    });
  });

  describe('with filters that depend on each other', () => {
    const regionDependent: QueryExpressionDashboardFilter = {
      id: 'host-filter',
      type: 'QUERY_EXPRESSION',
      name: 'Host',
      expression: 'Host',
      source: 'logs',
      where: '$__filter(Region, $region)',
      whereLanguage: 'sql',
      isBroadcastEnabled: true,
    };
    const promqlDependent: PromqlLabelDashboardFilter = {
      id: 'pod-filter',
      type: 'PROMETHEUS_LABEL',
      name: 'Pod',
      source: 'promql',
      label: 'pod',
      match: '{region=~"${region:regex}"}',
      isBroadcastEnabled: false,
      isVariableEnabled: true,
    };
    const guardedDependent: QueryExpressionDashboardFilter = {
      ...regionDependent,
      id: 'guarded-filter',
      where: '$__conditionalAll(Region IN ($region), $region)',
    };
    const filters = [
      regionFilter,
      zoneFilter,
      regionDependent,
      promqlDependent,
      guardedDependent,
    ];

    it('runs a dependent "All" query once the options it uses load', () => {
      responders[regionFilter.id] = () => loaded(['us', 'eu']);
      responders[zoneFilter.id] = variables =>
        loaded(valuesOf(variables, 'region').map(region => `${region}-1`));

      const { variables, unavailableByFilterId } = render(
        [allRegion, all('zone')],
        { filters },
      );

      expect(variables).toEqual([
        { name: 'region', values: ['eu', 'us'], all: true },
        { name: 'zone', values: ['eu-1', 'us-1'], all: true },
      ]);
      expect(unavailableByFilterId.size).toBe(0);
      const zoneCalls = mockValues.mock.calls.filter(([call]) =>
        call.filters.includes(zoneFilter),
      );
      expect(zoneCalls.length).toBeGreaterThan(0);
      for (const [call] of zoneCalls) {
        expect(valuesOf(call.variables, 'region')).toEqual(['eu', 'us']);
      }
    });

    it('holds dependents back while the options they use load', () => {
      responders[regionFilter.id] = () => ({ values: [], isLoading: true });

      const { unavailableVariables, unavailableByFilterId } = render(
        [allRegion, all('zone')],
        { filters },
      );

      expect(unavailableVariables.get('zone')).toEqual({
        isLoading: true,
        message: 'Loading the options for Zone…',
      });
      expect(unavailableByFilterId.get(zoneFilter.id)?.isLoading).toBe(true);
      expect(unavailableByFilterId.get(regionDependent.id)?.isLoading).toBe(
        true,
      );
      expect(unavailableByFilterId.get(promqlDependent.id)?.isLoading).toBe(
        true,
      );
      expect(unavailableByFilterId.has(guardedDependent.id)).toBe(false);
      expect(unavailableByFilterId.has(regionFilter.id)).toBe(false);
    });

    it('does not block a condition discarded by a static-list "All"', () => {
      responders[regionFilter.id] = () => ({ error: 'boom' });
      const guarded = {
        ...regionDependent,
        where: '$__conditionalAll(Region IN ($region), $env)',
      };

      const { unavailableByFilterId } = render(
        [allRegion, { ...all('env'), values: ['dev', 'prod'] }],
        { filters: [regionFilter, staticFilter, guarded] },
      );

      expect(unavailableByFilterId.has(guarded.id)).toBe(false);
    });

    it("passes a failed dependency's error on", () => {
      responders[regionFilter.id] = () => ({ error: 'boom' });

      const { unavailableVariables, unavailableByFilterId } = render(
        [allRegion, all('zone')],
        { filters },
      );

      const error = {
        isLoading: false,
        message: "Couldn't load the options for Region: boom",
      };
      expect(unavailableVariables.get('zone')).toEqual(error);
      expect(unavailableByFilterId.get(regionDependent.id)).toEqual(error);
      expect(unavailableByFilterId.get(promqlDependent.id)).toEqual(error);
    });

    it('passes on that a dependency has no options', () => {
      responders[regionFilter.id] = () => loaded([]);

      const { unavailableVariables, unavailableByFilterId } = render(
        [allRegion, all('zone')],
        { filters },
      );

      const error = {
        isLoading: false,
        message: '"All" on Region has no options: its query returned no rows.',
      };
      expect(unavailableVariables.get('zone')).toEqual(error);
      expect(unavailableByFilterId.get(zoneFilter.id)).toEqual(error);
      expect(unavailableByFilterId.get(regionDependent.id)).toEqual(error);
      expect(unavailableByFilterId.has(guardedDependent.id)).toBe(false);
      const zoneCalls = mockValues.mock.calls.filter(([call]) =>
        call.filters.includes(zoneFilter),
      );
      expect(zoneCalls).toEqual([]);
    });

    it('reruns a dependent when the options it used change', () => {
      responders[regionFilter.id] = () => loaded(['us']);
      responders[zoneFilter.id] = variables =>
        loaded(valuesOf(variables, 'region').map(region => `${region}-1`));
      const { result, rerender } = renderHook(() =>
        useExpandedSqlQueryVariables({
          filters,
          variables: [allRegion, all('zone')],
          dateRange: [new Date(0), new Date(1000)],
        }),
      );
      expect(result.current.variables?.[1].values).toEqual(['us-1']);

      responders[regionFilter.id] = () => loaded(['us', 'eu']);
      rerender();

      expect(result.current.variables?.[1].values).toEqual(['eu-1', 'us-1']);
    });

    it('drops the options of a filter that leaves "All"', () => {
      responders[regionFilter.id] = () => loaded(['us']);
      responders[zoneFilter.id] = () => loaded(['z']);
      const { result, rerender } = renderHook(
        ({ variables }) =>
          useExpandedSqlQueryVariables({
            filters,
            variables,
            dateRange: [new Date(0), new Date(1000)],
          }),
        { initialProps: { variables: [allRegion, all('zone')] } },
      );
      expect(result.current.variables?.[1].values).toEqual(['z']);

      rerender({ variables: [allRegion, { name: 'zone', values: ['a'] }] });

      expect(result.current.variables).toEqual([
        { name: 'region', values: ['us'], all: true },
        { name: 'zone', values: ['a'] },
      ]);
    });
  });

  describe('with filters whose queries reference each other', () => {
    const cloudFilter = sqlFilter(
      'cloud-filter',
      'Cloud',
      'SELECT cloud FROM t WHERE $__filter(tier, $tier)',
    );
    const tierFilter = sqlFilter(
      'tier-filter',
      'Tier',
      'SELECT tier FROM t WHERE $__filter(cloud, $cloud)',
    );
    const error = {
      isLoading: false,
      message:
        'Cloud and Tier reference each other in their options queries, which "All" doesn\'t support. Remove one of the references.',
    };

    it('disables them, for tiles and dropdowns, without querying', () => {
      const { variables, unavailableVariables, unavailableByFilterId } = render(
        [all('cloud'), all('tier')],
        {
          filters: [cloudFilter, tierFilter],
        },
      );

      expect(mockValues).toHaveBeenCalledWith(
        expect.objectContaining({ filters: [] }),
      );
      expect(variables).toEqual([all('cloud'), all('tier')]);
      expect(unavailableVariables.get('cloud')).toEqual(error);
      expect(unavailableVariables.get('tier')).toEqual(error);
      expect(unavailableByFilterId.get(cloudFilter.id)).toEqual(error);
      expect(unavailableByFilterId.get(tierFilter.id)).toEqual(error);
    });

    it('does not assign a broadcast-only filter error to an unrelated variable', () => {
      const broadcastFilter: QueryExpressionDashboardFilter = {
        id: 'broadcast-region',
        type: 'QUERY_EXPRESSION',
        name: 'Region',
        expression: 'Region',
        source: 'logs',
        where: '$__filter(Cloud, $cloud)',
        isBroadcastEnabled: true,
        isVariableEnabled: false,
      };
      const regionVariable: StaticListDashboardFilter = {
        ...staticFilter,
        name: 'Allowed regions',
        variableName: 'Region',
        options: ['eu'],
      };
      const { unavailableVariables, unavailableByFilterId } = render(
        [all('cloud'), all('tier'), { name: 'Region', values: ['eu'] }],
        { filters: [cloudFilter, tierFilter, broadcastFilter, regionVariable] },
      );

      expect(unavailableByFilterId.get(broadcastFilter.id)).toEqual(error);
      expect(unavailableVariables.has('Region')).toBe(false);
    });

    it('disables them whatever is selected', () => {
      const { unavailableVariables, unavailableByFilterId } = render(
        [all('cloud'), { name: 'tier', values: ['gold'] }],
        { filters: [cloudFilter, tierFilter] },
      );

      expect(unavailableVariables.get('tier')).toEqual(error);
      expect(unavailableByFilterId.get(tierFilter.id)).toEqual(error);
    });
  });
});

describe('getVariableWarningsMessage', () => {
  it("joins the warnings for the tile's variables", () => {
    const warnings = new Map([
      ['a', 'A may be incomplete.'],
      ['b', 'B may be incomplete.'],
    ]);

    expect(
      getVariableWarningsMessage(
        [
          { name: 'a', values: [] },
          { name: 'c', values: [] },
        ],
        warnings,
      ),
    ).toBe('A may be incomplete.');
    expect(
      getVariableWarningsMessage([{ name: 'c', values: [] }], warnings),
    ).toBeUndefined();
  });
});

describe('getUnavailableVariablesMessage', () => {
  const unavailable = new Map([
    ['a', { isLoading: true, message: 'Loading A.' }],
    ['b', { isLoading: false, message: 'B failed.' }],
  ]);

  it('is undefined when the tile references no unavailable variable', () => {
    expect(
      getUnavailableVariablesMessage([{ name: 'c', values: [] }], unavailable),
    ).toBeUndefined();
  });

  it('shows errors over loading', () => {
    expect(
      getUnavailableVariablesMessage(
        [
          { name: 'a', values: [] },
          { name: 'b', values: [] },
        ],
        unavailable,
      ),
    ).toBe('B failed.');
    expect(
      getUnavailableVariablesMessage([{ name: 'a', values: [] }], unavailable),
    ).toBe('Loading A.');
  });
});
