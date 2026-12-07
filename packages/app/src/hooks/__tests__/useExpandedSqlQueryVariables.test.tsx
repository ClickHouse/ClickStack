import {
  ChartVariable,
  SqlQueryDashboardFilter,
  StaticListDashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import { renderHook } from '@testing-library/react';

import {
  getUnavailableVariablesMessage,
  getVariableWarningsMessage,
  useExpandedSqlQueryVariables,
} from '@/hooks/useExpandedSqlQueryVariables';
import { useSqlQueryFilterValues } from '@/hooks/useSqlQueryFilterValues';

jest.mock('@/hooks/useSqlQueryFilterValues', () => ({
  useSqlQueryFilterValues: jest.fn(),
}));

const mockValues = jest.mocked(useSqlQueryFilterValues);

const sqlFilter: SqlQueryDashboardFilter = {
  id: 'region-filter',
  type: 'SQL_QUERY',
  name: 'Region',
  connection: 'conn1',
  sqlTemplate: 'SELECT region FROM regions',
  allowAll: true,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
  variableName: 'region',
};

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

const allRegion: ChartVariable = { name: 'region', values: [], all: true };

const mockResult = (
  result:
    | { values: string[]; isLoading: boolean; isCutOff?: boolean }
    | undefined,
  error?: string,
) =>
  mockValues.mockReturnValue({
    data: new Map(result ? [[sqlFilter.id, result]] : []),
    erroredFilterIds: new Set(error != null ? [sqlFilter.id] : []),
    filterErrorMessages: new Map(error ? [[sqlFilter.id, error]] : []),
    isLoading: false,
    isFetching: false,
    isError: error != null,
  });

const render = (
  variables: ChartVariable[],
  unresolvedReferenceVariablesByFilterId?: ReadonlyMap<string, string[]>,
) =>
  renderHook(() =>
    useExpandedSqlQueryVariables({
      filters: [sqlFilter, staticFilter],
      unresolvedReferenceVariablesByFilterId,
      variables,
      dateRange: [new Date(0), new Date(1000)],
    }),
  ).result.current;

describe('useExpandedSqlQueryVariables', () => {
  beforeEach(() => mockValues.mockReset());

  it('expands "All" on a SQL query filter with its loaded options, sorted', () => {
    mockResult({ values: ['us-west', 'eu-west'], isLoading: false });

    const { variables, unavailableVariables } = render([allRegion]);

    expect(variables).toEqual([
      { name: 'region', values: ['eu-west', 'us-west'], all: true },
    ]);
    expect(unavailableVariables.size).toBe(0);
  });

  it('warns about "All" expanded from a cut-off options list', () => {
    mockResult({ values: ['eu-west'], isLoading: false, isCutOff: true });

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
    mockResult(undefined);

    render([
      { name: 'region', values: ['eu-west'] },
      { name: 'env', values: ['dev', 'prod'], all: true },
    ]);

    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ filters: [] }),
    );
  });

  it('marks the variable loading until its options arrive', () => {
    mockResult({ values: [], isLoading: true });

    const { variables, unavailableVariables } = render([allRegion]);

    expect(variables).toEqual([allRegion]);
    expect(unavailableVariables.get('region')).toEqual({
      isLoading: true,
      message: 'Loading the options for Region…',
    });
  });

  it('reports a failed options query', () => {
    mockResult({ values: [], isLoading: false }, 'Unknown table');

    const { unavailableVariables } = render([allRegion]);

    expect(unavailableVariables.get('region')).toEqual({
      isLoading: false,
      message: "Couldn't load the options for Region: Unknown table",
    });
  });

  it('refuses to expand more than 1,000 options', () => {
    const values = Array.from({ length: 1001 }, (_, i) => `r${i}`);
    mockResult({ values, isLoading: false });

    const { variables, unavailableVariables } = render([allRegion]);

    expect(variables).toEqual([allRegion]);
    expect(unavailableVariables.get('region')?.message).toContain(
      'covers more than 1,000 options',
    );
  });

  it('waits on an unselected connection variable without querying', () => {
    mockResult(undefined);

    const { unavailableVariables } = render(
      [allRegion],
      new Map([[sqlFilter.id, ['conn']]]),
    );

    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ filters: [] }),
    );
    expect(unavailableVariables.get('region')).toEqual({
      isLoading: false,
      message: 'Select a value for $conn to load the options for Region.',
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
