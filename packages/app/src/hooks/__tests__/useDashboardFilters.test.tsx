import {
  ADHOC_FILTER_MAX_CONDITIONS,
  AdhocDashboardFilter,
  AdhocFilterCondition,
  BroadcastFilter,
  ChartVariable,
  DashboardFilter,
  DashboardFilterOptionsFilter,
  DashboardFilterValue,
  QueryExpressionDashboardFilter,
  SourceKind,
  StaticListDashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import { substituteVariables } from '@hyperdx/common-utils/dist/variables';
import { act, renderHook } from '@testing-library/react';

import useDashboardFilters from '@/hooks/useDashboardFilters';

const regexOptionsFilter = (pattern: string): DashboardFilterOptionsFilter => ({
  type: 'regex',
  pattern,
  target: 'label',
});

// Mock nuqs useQueryState with a simple useState-like implementation
let mockState: DashboardFilterValue[] | null = null;
const mockSetState = jest.fn(
  (
    updater:
      | DashboardFilterValue[]
      | null
      | ((
          prev: DashboardFilterValue[] | null,
        ) => DashboardFilterValue[] | null),
  ) => {
    if (typeof updater === 'function') {
      mockState = updater(mockState);
    } else {
      mockState = updater;
    }
  },
);

jest.mock('nuqs', () => ({
  useQueryState: () => [mockState, mockSetState],
  createParser: <T,>(opts: T) => opts,
}));

describe('useDashboardFilters', () => {
  const mockFilters: QueryExpressionDashboardFilter[] = [
    {
      id: 'filter1',
      type: 'QUERY_EXPRESSION',
      name: 'Environment',
      expression: 'environment',
      source: 'logs',
    },
    {
      id: 'filter2',
      type: 'QUERY_EXPRESSION',
      name: 'Service',
      expression: 'service.name',
      source: 'traces',
    },
    {
      id: 'filter3',
      type: 'QUERY_EXPRESSION',
      name: 'Status',
      expression: 'status_code',
      source: 'logs',
    },
  ];

  const selectionFor = (
    result: { current: ReturnType<typeof useDashboardFilters> },
    filterId: string,
  ) => result.current.selectionByFilterId.get(filterId);

  const conditionsFor = (queries: BroadcastFilter[]) =>
    queries.map(q => q.condition);

  beforeEach(() => {
    mockState = null;
    mockSetState.mockClear();
  });

  it('should initialize with empty filter values', () => {
    const { result } = renderHook(() => useDashboardFilters(mockFilters));

    expect(result.current.selectionByFilterId.size).toBe(0);
    expect(result.current.broadcastedFilters).toEqual([]);
  });

  it('should set a single filter value', () => {
    const { result } = renderHook(() => useDashboardFilters(mockFilters));

    act(() => {
      result.current.setFilterValue('filter1', ['production']);
    });

    // Re-render to pick up the new mockState
    const { result: result2 } = renderHook(() =>
      useDashboardFilters(mockFilters),
    );

    expect(selectionFor(result2, 'filter1')?.included).toEqual(
      new Set(['production']),
    );
  });

  it('should set multiple values for a single filter (multi-select)', () => {
    const { result } = renderHook(() => useDashboardFilters(mockFilters));

    act(() => {
      result.current.setFilterValue('filter1', ['production', 'staging']);
    });

    const { result: result2 } = renderHook(() =>
      useDashboardFilters(mockFilters),
    );

    expect(selectionFor(result2, 'filter1')?.included).toEqual(
      new Set(['production', 'staging']),
    );
  });

  it('should generate IN clause for multi-select values', () => {
    const { result } = renderHook(() => useDashboardFilters(mockFilters));

    act(() => {
      result.current.setFilterValue('filter1', ['production', 'staging']);
    });

    const { result: result2 } = renderHook(() =>
      useDashboardFilters(mockFilters),
    );

    expect(conditionsFor(result2.current.broadcastedFilters)).toEqual([
      "toString(environment) IN ('production', 'staging')",
    ]);
  });

  it('should clear filter when set to empty array', () => {
    const { result } = renderHook(() => useDashboardFilters(mockFilters));

    act(() => {
      result.current.setFilterValue('filter1', ['production']);
    });
    act(() => {
      result.current.setFilterValue('filter1', []);
    });

    const { result: result2 } = renderHook(() =>
      useDashboardFilters(mockFilters),
    );

    expect(selectionFor(result2, 'filter1')).toBeUndefined();
    expect(result2.current.broadcastedFilters).toEqual([]);
  });

  it('should support multi-select on multiple expressions simultaneously', () => {
    const { result } = renderHook(() => useDashboardFilters(mockFilters));

    act(() => {
      result.current.setFilterValue('filter1', ['production', 'staging']);
    });
    act(() => {
      result.current.setFilterValue('filter2', ['api', 'web']);
    });

    const { result: result2 } = renderHook(() =>
      useDashboardFilters(mockFilters),
    );

    expect(selectionFor(result2, 'filter1')?.included).toEqual(
      new Set(['production', 'staging']),
    );
    expect(selectionFor(result2, 'filter2')?.included).toEqual(
      new Set(['api', 'web']),
    );
    expect(result2.current.broadcastedFilters).toHaveLength(2);
  });

  it('should replace previous multi-select values when updated', () => {
    const { result } = renderHook(() => useDashboardFilters(mockFilters));

    act(() => {
      result.current.setFilterValue('filter1', ['production', 'staging']);
    });
    act(() => {
      result.current.setFilterValue('filter1', ['development']);
    });

    const { result: result2 } = renderHook(() =>
      useDashboardFilters(mockFilters),
    );

    expect(selectionFor(result2, 'filter1')?.included).toEqual(
      new Set(['development']),
    );
  });

  it('should ignore a write targeting a filter the dashboard does not declare', () => {
    const { result } = renderHook(() => useDashboardFilters(mockFilters));

    act(() => {
      result.current.setFilterValue('filter1', ['production']);
    });
    act(() => {
      result.current.setFilterValue('nonexistent', ['value']);
    });

    const { result: result2 } = renderHook(() =>
      useDashboardFilters(mockFilters),
    );

    expect(Array.from(result2.current.selectionByFilterId.keys())).toEqual([
      'filter1',
    ]);
  });

  it('should clear one filter without affecting others', () => {
    const { result } = renderHook(() => useDashboardFilters(mockFilters));

    act(() => {
      result.current.setFilterValue('filter1', ['production', 'staging']);
    });
    act(() => {
      result.current.setFilterValue('filter2', ['api']);
    });
    act(() => {
      result.current.setFilterValue('filter1', []);
    });

    const { result: result2 } = renderHook(() =>
      useDashboardFilters(mockFilters),
    );

    expect(selectionFor(result2, 'filter1')).toBeUndefined();
    expect(selectionFor(result2, 'filter2')?.included).toEqual(
      new Set(['api']),
    );
  });

  describe('getFilterQueriesForSource', () => {
    it('applies an unscoped filter to every tile', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];

      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      expect(
        conditionsFor(result.current.getFilterQueriesForSource('logs')),
      ).toEqual(["toString(environment) IN ('production')"]);
      expect(
        conditionsFor(result.current.getFilterQueriesForSource('traces')),
      ).toEqual(["toString(environment) IN ('production')"]);
    });

    it('applies a scoped filter only to tiles on a listed source', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];
      const filters: DashboardFilter[] = [
        { ...mockFilters[0], appliesToSourceIds: ['logs'] },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(result.current.getFilterQueriesForSource('logs')).toHaveLength(1);
      expect(result.current.getFilterQueriesForSource('traces')).toEqual([]);
    });

    it('applies a broadcast-disabled filter to no tile', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];
      const filters: DashboardFilter[] = [
        { ...mockFilters[0], isBroadcastEnabled: false },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(result.current.getFilterQueriesForSource('logs')).toEqual([]);
      expect(result.current.getFilterQueriesForSource('traces')).toEqual([]);
      expect(result.current.getFilterQueriesForSource(undefined)).toEqual([]);
      // The value still exists for the filter bar and for variable use.
      expect(selectionFor(result, 'filter1')?.included).toEqual(
        new Set(['production']),
      );
    });

    it('applies a broadcast-disabled filter to no tile even when it is scoped', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];
      const filters: DashboardFilter[] = [
        {
          ...mockFilters[0],
          isBroadcastEnabled: false,
          appliesToSourceIds: ['logs'],
        },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(result.current.getFilterQueriesForSource('logs')).toEqual([]);
    });

    it('keeps broadcasting when the field is absent or explicitly true', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];
      const filters: DashboardFilter[] = [
        { ...mockFilters[0], isBroadcastEnabled: true },
      ];

      const { result: withTrue } = renderHook(() =>
        useDashboardFilters(filters),
      );
      const { result: withMissing } = renderHook(() =>
        useDashboardFilters([mockFilters[0]]),
      );

      expect(withTrue.current.getFilterQueriesForSource('logs')).toHaveLength(
        1,
      );
      expect(
        withMissing.current.getFilterQueriesForSource('logs'),
      ).toHaveLength(1);
    });

    it('broadcasts when a sibling definition on the same expression still broadcasts', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];
      const filters: DashboardFilter[] = [
        { ...mockFilters[0], id: 'a', isBroadcastEnabled: false },
        {
          ...mockFilters[0],
          id: 'b',
          isBroadcastEnabled: true,
          appliesToSourceIds: ['traces'],
        },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(result.current.getFilterQueriesForSource('traces')).toHaveLength(
        1,
      );
      expect(result.current.getFilterQueriesForSource('logs')).toEqual([]);
    });

    it('applies a variable-enabled filter reading a variable-keyed entry', () => {
      mockState = [{ type: 'variable', name: 'env', values: ['production'] }];
      const filters: DashboardFilter[] = [
        {
          ...mockFilters[0],
          isVariableEnabled: true,
          variableName: 'env',
          appliesToSourceIds: ['logs'],
        },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(
        conditionsFor(result.current.getFilterQueriesForSource('logs')),
      ).toEqual(["toString(environment) IN ('production')"]);
      expect(result.current.getFilterQueriesForSource('traces')).toEqual([]);
    });
  });

  describe('filterQueries', () => {
    it('omits broadcast-disabled filters', () => {
      mockState = [
        { type: 'sql', condition: "environment IN ('production')" },
        { type: 'sql', condition: "service.name IN ('api')" },
      ];
      const filters: DashboardFilter[] = [
        { ...mockFilters[0], isBroadcastEnabled: false },
        mockFilters[1],
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(conditionsFor(result.current.broadcastedFilters)).toEqual([
        "toString(service.name) IN ('api')",
      ]);
      // Preset dashboards never persist the field, so they keep broadcasting.
      expect(Array.from(result.current.selectionByFilterId.keys())).toEqual([
        'filter1',
        'filter2',
      ]);
    });
  });

  describe('variables', () => {
    it('is empty when no filter is variable-enabled', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];

      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      expect(result.current.variables).toEqual([]);
    });

    it('exposes a variable-enabled filter with its expression and selection', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];
      const filters: DashboardFilter[] = [
        { ...mockFilters[0], isVariableEnabled: true, variableName: 'env' },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(result.current.variables).toEqual([
        { name: 'env', expression: 'environment', values: ['production'] },
      ]);
    });

    it('derives the name from the filter name when none is set', () => {
      const filters: DashboardFilter[] = [
        { ...mockFilters[1], isVariableEnabled: true },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(result.current.variables).toEqual([
        { name: 'Service', expression: 'service.name', values: [] },
      ]);
    });

    it('excludes filters that are not variable-enabled', () => {
      mockState = [
        { type: 'sql', condition: "environment IN ('production')" },
        { type: 'sql', condition: "service.name IN ('api')" },
      ];
      const filters: DashboardFilter[] = [
        mockFilters[0],
        { ...mockFilters[1], isVariableEnabled: true, variableName: 'service' },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(result.current.variables.map(v => v.name)).toEqual(['service']);
    });

    it('exposes a broadcast-disabled filter as a variable', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];
      const filters: DashboardFilter[] = [
        {
          ...mockFilters[0],
          isBroadcastEnabled: false,
          isVariableEnabled: true,
          variableName: 'env',
        },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(result.current.getFilterQueriesForSource('logs')).toEqual([]);
      expect(result.current.variables).toEqual([
        { name: 'env', expression: 'environment', values: ['production'] },
      ]);
    });

    it('yields an empty value list when nothing is selected', () => {
      const filters: DashboardFilter[] = [
        { ...mockFilters[0], isVariableEnabled: true, variableName: 'env' },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(result.current.variables).toEqual([
        { name: 'env', expression: 'environment', values: [] },
      ]);
    });

    it('sorts values so selection order does not change the payload', () => {
      const filters: DashboardFilter[] = [
        { ...mockFilters[0], isVariableEnabled: true, variableName: 'env' },
      ];
      const { result } = renderHook(() => useDashboardFilters(filters));

      act(() => {
        result.current.setFilterValue('filter1', [
          'staging',
          'development',
          'production',
        ]);
      });

      const { result: result2 } = renderHook(() =>
        useDashboardFilters(filters),
      );

      expect(result2.current.variables[0].values).toEqual([
        'development',
        'production',
        'staging',
      ]);
    });

    it('keeps the first definition when two share a variable name', () => {
      mockState = [
        { type: 'sql', condition: "environment IN ('production')" },
        { type: 'sql', condition: "service.name IN ('api')" },
      ];
      const filters: DashboardFilter[] = [
        { ...mockFilters[0], isVariableEnabled: true, variableName: 'dupe' },
        { ...mockFilters[1], isVariableEnabled: true, variableName: 'dupe' },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(result.current.variables).toEqual([
        { name: 'dupe', expression: 'environment', values: ['production'] },
      ]);
    });
  });

  describe('ignoredFilterExpressions', () => {
    it('is empty when no URL filters are set', () => {
      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      expect(result.current.ignoredFilterExpressions).toEqual([]);
    });

    it('is empty when URL filters only reference declared expressions', () => {
      mockState = [
        { type: 'sql', condition: "environment IN ('production')" },
        { type: 'sql', condition: "service.name IN ('api')" },
      ];

      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      expect(result.current.ignoredFilterExpressions).toEqual([]);
    });

    it('lists a single ignored expression not declared by the dashboard', () => {
      mockState = [
        { type: 'sql', condition: "environment IN ('production')" },
        { type: 'sql', condition: "team IN ('platform')" },
      ];

      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      expect(result.current.ignoredFilterExpressions).toEqual(['team']);
      // sanity: declared expression still wins through normal path
      expect(selectionFor(result, 'filter1')?.included).toEqual(
        new Set(['production']),
      );
    });

    it('lists multiple ignored expressions in URL-encounter order', () => {
      mockState = [
        { type: 'sql', condition: "team IN ('platform')" },
        { type: 'sql', condition: "environment IN ('production')" },
        { type: 'sql', condition: "region IN ('us-east-1')" },
        { type: 'sql', condition: "owner IN ('drew')" },
      ];

      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      expect(result.current.ignoredFilterExpressions).toEqual([
        'team',
        'region',
        'owner',
      ]);
      expect(Array.from(result.current.selectionByFilterId.keys())).toEqual([
        'filter1',
      ]);
    });

    it('does not flag declared expressions with no URL values as ignored', () => {
      // URL is empty — every declared expression has no values, but none of
      // them should be reported as ignored since they are valid dashboard
      // filters that just happen to be unset.
      mockState = null;

      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      expect(result.current.selectionByFilterId.size).toBe(0);
      expect(result.current.ignoredFilterExpressions).toEqual([]);
    });

    it('does not flag an expression owned only by variable-enabled filters', () => {
      // A legacy expression-keyed entry aimed at a variable-enabled filter is a
      // valid back-compat entry that just applied — not an ignored one.
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];
      const filters: DashboardFilter[] = [
        { ...mockFilters[0], isVariableEnabled: true, variableName: 'env' },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(result.current.ignoredFilterExpressions).toEqual([]);
      expect(result.current.ignoredVariableNames).toEqual([]);
      expect(selectionFor(result, 'filter1')?.included).toEqual(
        new Set(['production']),
      );
    });
  });

  describe('ignoredVariableNames', () => {
    const envVariableFilter: DashboardFilter = {
      ...mockFilters[0],
      isVariableEnabled: true,
      variableName: 'env',
    };

    it('is empty when every variable entry names a declared variable', () => {
      mockState = [{ type: 'variable', name: 'env', values: ['production'] }];

      const { result } = renderHook(() =>
        useDashboardFilters([envVariableFilter]),
      );

      expect(result.current.ignoredVariableNames).toEqual([]);
    });

    it('lists a variable entry naming no declared variable-enabled filter', () => {
      mockState = [
        { type: 'variable', name: 'nope', values: ['x'] },
        { type: 'variable', name: 'env', values: ['production'] },
      ];

      const { result } = renderHook(() =>
        useDashboardFilters([envVariableFilter]),
      );

      expect(result.current.ignoredVariableNames).toEqual(['nope']);
      expect(result.current.ignoredFilterExpressions).toEqual([]);
      expect(selectionFor(result, 'filter1')?.included).toEqual(
        new Set(['production']),
      );
    });

    it('treats a name matching a filter with variables turned off as orphaned', () => {
      mockState = [{ type: 'variable', name: 'Environment', values: ['x'] }];

      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      expect(result.current.ignoredVariableNames).toEqual(['Environment']);
    });

    it('keeps an orphaned variable entry across a write to another filter', () => {
      mockState = [
        { type: 'variable', name: 'nope', values: ['x'] },
        { type: 'variable', name: 'env', values: ['production'] },
      ];

      const { result } = renderHook(() =>
        useDashboardFilters([envVariableFilter]),
      );

      act(() => {
        result.current.setFilterValue('filter1', ['staging']);
      });

      expect(mockState).toEqual([
        { type: 'variable', name: 'env', values: ['staging'] },
        { type: 'variable', name: 'nope', values: ['x'] },
      ]);
    });
  });

  describe('removeIgnoredFilterState', () => {
    const envVariableFilter: DashboardFilter = {
      ...mockFilters[0],
      isVariableEnabled: true,
      variableName: 'env',
    };

    it('drops ignored expression entries, keeping declared selections', () => {
      mockState = [
        { type: 'sql', condition: "environment IN ('production')" },
        { type: 'sql', condition: "team IN ('platform')" },
      ];

      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      act(() => {
        result.current.removeIgnoredFilterState();
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: "environment IN ('production')" },
      ]);
    });

    it('drops orphaned variable entries, keeping declared ones', () => {
      mockState = [
        { type: 'variable', name: 'nope', values: ['x'] },
        { type: 'variable', name: 'env', values: ['production'] },
      ];

      const { result } = renderHook(() =>
        useDashboardFilters([envVariableFilter]),
      );

      act(() => {
        result.current.removeIgnoredFilterState();
      });

      expect(mockState).toEqual([
        { type: 'variable', name: 'env', values: ['production'] },
      ]);
    });

    it('clears both ignored expressions and orphaned variables at once', () => {
      mockState = [
        { type: 'sql', condition: "team IN ('platform')" },
        { type: 'variable', name: 'env', values: ['production'] },
        { type: 'variable', name: 'nope', values: ['x'] },
      ];

      const { result } = renderHook(() =>
        useDashboardFilters([envVariableFilter]),
      );

      act(() => {
        result.current.removeIgnoredFilterState();
      });

      expect(mockState).toEqual([
        { type: 'variable', name: 'env', values: ['production'] },
      ]);
    });

    it('is a no-op when there is no stale state', () => {
      mockState = [{ type: 'variable', name: 'env', values: ['production'] }];

      const { result } = renderHook(() =>
        useDashboardFilters([envVariableFilter]),
      );

      act(() => {
        result.current.removeIgnoredFilterState();
      });

      expect(mockSetState).not.toHaveBeenCalled();
      expect(mockState).toEqual([
        { type: 'variable', name: 'env', values: ['production'] },
      ]);
    });
  });

  describe('entry format', () => {
    const envVariableFilter: DashboardFilter = {
      ...mockFilters[0],
      isVariableEnabled: true,
      variableName: 'env',
    };

    it('writes a variable-keyed entry for a variable-enabled filter', () => {
      const { result } = renderHook(() =>
        useDashboardFilters([envVariableFilter]),
      );

      act(() => {
        result.current.setFilterValue('filter1', ['production']);
      });

      expect(mockState).toEqual([
        { type: 'variable', name: 'env', values: ['production'] },
      ]);
    });

    it('writes an expression-keyed entry for a filter that is not variable-enabled', () => {
      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      act(() => {
        result.current.setFilterValue('filter1', ['production']);
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: "environment IN ('production')" },
      ]);
    });

    it('writes an expression-keyed entry for preset-shaped filters', () => {
      // Preset dashboard filters carry no variable fields at all.
      const { result } = renderHook(() =>
        useDashboardFilters([mockFilters[1]]),
      );

      act(() => {
        result.current.setFilterValue('filter2', ['api']);
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: "service.name IN ('api')" },
      ]);
    });

    it('reads a legacy entry for a variable-enabled filter and migrates it on the next write', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];
      const filters = [envVariableFilter, mockFilters[1]];

      const { result } = renderHook(() => useDashboardFilters(filters));
      expect(selectionFor(result, 'filter1')?.included).toEqual(
        new Set(['production']),
      );

      // Touching a *different* filter still migrates the whole array.
      act(() => {
        result.current.setFilterValue('filter2', ['api']);
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: "service.name IN ('api')" },
        { type: 'variable', name: 'env', values: ['production'] },
      ]);
    });

    it('clears a variable-keyed selection without resurrecting the legacy entry', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('production')" }];

      const { result } = renderHook(() =>
        useDashboardFilters([envVariableFilter]),
      );

      act(() => {
        result.current.setFilterValue('filter1', []);
      });

      expect(mockState).toEqual([]);
    });

    it('does not migrate a legacy exclusion, and does not lose it', () => {
      // `NOT IN` has no representation in the variable-keyed format.
      mockState = [
        { type: 'sql', condition: "environment NOT IN ('production')" },
      ];
      const filters = [envVariableFilter, mockFilters[1]];

      const { result } = renderHook(() => useDashboardFilters(filters));

      act(() => {
        result.current.setFilterValue('filter2', ['api']);
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: "environment NOT IN ('production')" },
        { type: 'sql', condition: "service.name IN ('api')" },
      ]);
    });

    it('does not migrate a legacy range, and does not lose it', () => {
      mockState = [{ type: 'sql', condition: 'environment BETWEEN 1 AND 2' }];
      const filters = [envVariableFilter, mockFilters[1]];

      const { result } = renderHook(() => useDashboardFilters(filters));

      act(() => {
        result.current.setFilterValue('filter2', ['api']);
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: 'environment BETWEEN 1 AND 2' },
        { type: 'sql', condition: "service.name IN ('api')" },
      ]);
    });

    it('carries an entry no scheme can represent through a write', () => {
      mockState = [
        { type: 'lucene', condition: 'level:error' },
        { type: 'sql', condition: "environment IN ('production')" },
      ];

      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      act(() => {
        result.current.setFilterValue('filter2', ['api']);
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: "environment IN ('production')" },
        { type: 'sql', condition: "service.name IN ('api')" },
        { type: 'lucene', condition: 'level:error' },
      ]);
    });

    it('does not grow the param when a filter expression cannot round-trip', () => {
      // `parseQuery` rejects a clause whose key carries a top-level comparison
      // operator, so `Duration > 1000000 IN ('v')` reads back as nothing. The
      // selection can't persist for such a filter (true before this format too),
      // but each write must still replace the dead entry rather than append to
      // it — carrying it as passthrough grew the URL by one entry per click.
      const filters: DashboardFilter[] = [
        {
          id: 'filter1',
          type: 'QUERY_EXPRESSION',
          name: 'Slow',
          expression: 'Duration > 1000000',
          source: 'logs',
        },
      ];

      for (const value of ['v0', 'v1', 'v2', 'v3']) {
        const { result } = renderHook(() => useDashboardFilters(filters));
        act(() => {
          result.current.setFilterValue('filter1', [value]);
        });
      }

      expect(mockState).toEqual([
        { type: 'sql', condition: "Duration > 1000000 IN ('v3')" },
      ]);
    });

    it('keeps a literal "true" quoted, which the legacy format cannot', () => {
      const { result } = renderHook(() =>
        useDashboardFilters([envVariableFilter]),
      );

      act(() => {
        result.current.setFilterValue('filter1', ['true']);
      });

      const { result: result2 } = renderHook(() =>
        useDashboardFilters([envVariableFilter]),
      );

      expect(mockState).toEqual([
        { type: 'variable', name: 'env', values: ['true'] },
      ]);
      expect(conditionsFor(result2.current.broadcastedFilters)).toEqual([
        "toString(environment) IN ('true')",
      ]);
    });

    it('coerces an unquoted legacy `true` to a boolean, which the variable format avoids', () => {
      // Documents the known lossiness of expression keying: an unquoted `true`
      // in the URL parses back as a JS boolean and re-renders unquoted, which
      // is a type error against a String column.
      mockState = [{ type: 'sql', condition: 'environment IN (true)' }];

      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      expect(conditionsFor(result.current.broadcastedFilters)).toEqual([
        'toString(environment) IN (true)',
      ]);
    });
  });

  describe('two filters sharing one expression', () => {
    const sharedExpressionFilters: DashboardFilter[] = [
      {
        id: 'shared-variable',
        type: 'QUERY_EXPRESSION',
        name: 'Service A',
        expression: 'ServiceName',
        source: 'logs',
        isVariableEnabled: true,
        variableName: 'svcA',
      },
      {
        id: 'shared-plain',
        type: 'QUERY_EXPRESSION',
        name: 'Service B',
        expression: 'ServiceName',
        source: 'logs',
      },
    ];

    it('holds independent selections and emits one predicate per definition', () => {
      mockState = [
        { type: 'variable', name: 'svcA', values: ['accounting'] },
        { type: 'sql', condition: "ServiceName IN ('frontend')" },
      ];

      const { result } = renderHook(() =>
        useDashboardFilters(sharedExpressionFilters),
      );

      expect(selectionFor(result, 'shared-variable')?.included).toEqual(
        new Set(['accounting']),
      );
      expect(selectionFor(result, 'shared-plain')?.included).toEqual(
        new Set(['frontend']),
      );
      // Two independent constraints on one column AND together.
      expect(conditionsFor(result.current.broadcastedFilters)).toEqual([
        "toString(ServiceName) IN ('accounting')",
        "toString(ServiceName) IN ('frontend')",
      ]);
    });

    it('de-duplicates identical predicates from two definitions', () => {
      mockState = [{ type: 'sql', condition: "ServiceName IN ('frontend')" }];
      const filters: DashboardFilter[] = [
        { ...sharedExpressionFilters[1], id: 'a' },
        { ...sharedExpressionFilters[1], id: 'b' },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      expect(conditionsFor(result.current.broadcastedFilters)).toEqual([
        "toString(ServiceName) IN ('frontend')",
      ]);
    });

    it('writes one variable entry and one sql entry, and keeps them independent', () => {
      const { result } = renderHook(() =>
        useDashboardFilters(sharedExpressionFilters),
      );

      act(() => {
        result.current.setFilterValue('shared-variable', ['accounting']);
      });
      act(() => {
        result.current.setFilterValue('shared-plain', ['frontend']);
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: "ServiceName IN ('frontend')" },
        { type: 'variable', name: 'svcA', values: ['accounting'] },
      ]);
    });

    it('lets the override win when two definitions share a variable name', () => {
      mockState = [{ type: 'variable', name: 'dupe', values: ['old'] }];
      const filters: DashboardFilter[] = [
        {
          ...sharedExpressionFilters[0],
          id: 'first',
          variableName: 'dupe',
        },
        {
          ...sharedExpressionFilters[0],
          id: 'second',
          variableName: 'dupe',
        },
      ];

      const { result } = renderHook(() => useDashboardFilters(filters));

      act(() => {
        result.current.setFilterValue('second', ['new']);
      });

      expect(mockState).toEqual([
        { type: 'variable', name: 'dupe', values: ['new'] },
      ]);
    });
  });

  describe('single-select filters', () => {
    const singleSelect: QueryExpressionDashboardFilter = {
      ...mockFilters[0],
      isVariableEnabled: true,
      variableName: 'env',
      maxSelections: 1,
    };

    it('honors only the first of several values in the URL', () => {
      mockState = [
        { type: 'variable', name: 'env', values: ['staging', 'prod'] },
      ];

      const { result } = renderHook(() => useDashboardFilters([singleSelect]));

      expect(selectionFor(result, 'filter1')?.included).toEqual(
        new Set(['staging']),
      );
      expect(result.current.variables).toEqual([
        {
          name: 'env',
          expression: 'environment',
          values: ['staging'],
          maxSelections: 1,
        },
      ]);
    });

    it('drops the extra values from the URL on the next write', () => {
      mockState = [
        { type: 'variable', name: 'env', values: ['staging', 'prod'] },
      ];
      const filters = [singleSelect, mockFilters[1]];

      const { result } = renderHook(() => useDashboardFilters(filters));

      act(() => {
        result.current.setFilterValue('filter2', ['api']);
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: "service.name IN ('api')" },
        { type: 'variable', name: 'env', values: ['staging'] },
      ]);
    });
  });

  describe('"All" selection', () => {
    const envFilter: StaticListDashboardFilter = {
      id: 'env',
      type: 'STATIC_LIST',
      name: 'Environment',
      options: ['staging', 'prod'],
      allowAll: true,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
      variableName: 'env',
    };
    const allEntry: DashboardFilterValue = {
      type: 'variable',
      name: 'env',
      values: [],
      all: true,
    };

    it('stores "All" as an all entry', () => {
      const { result } = renderHook(() => useDashboardFilters([envFilter]));

      act(() => {
        result.current.setFilterValue('env', { all: true });
      });

      expect(mockState).toEqual([allEntry]);
    });

    it('keeps "All" when a sibling filter changes', () => {
      mockState = [allEntry];
      const filters = [envFilter, mockFilters[1]];
      const { result } = renderHook(() => useDashboardFilters(filters));

      act(() => {
        result.current.setFilterValue('filter2', ['api']);
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: "service.name IN ('api')" },
        allEntry,
      ]);
    });

    it('drops "All" for a filter that does not offer it', () => {
      mockState = [allEntry];
      const filters = [{ ...envFilter, allowAll: false }, mockFilters[1]];
      const { result } = renderHook(() => useDashboardFilters(filters));

      act(() => {
        result.current.setFilterValue('filter2', ['api']);
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: "service.name IN ('api')" },
      ]);
    });

    it('expands a static list to every option on the variable', () => {
      mockState = [allEntry];

      const { result } = renderHook(() => useDashboardFilters([envFilter]));

      expect(result.current.variables).toEqual([
        {
          name: 'env',
          expression: undefined,
          values: ['prod', 'staging'],
          maxSelections: undefined,
          all: true,
        },
      ]);
    });

    it('satisfies a required filter', () => {
      mockState = [allEntry];

      const { result } = renderHook(() =>
        useDashboardFilters([{ ...envFilter, minSelections: 1 }]),
      );

      expect(result.current.unsatisfiedRequiredFilters).toEqual([]);
    });
  });

  describe('ad hoc filters', () => {
    const adhocFilter: AdhocDashboardFilter = {
      id: 'adhoc1',
      type: 'ADHOC',
      isBroadcastEnabled: true,
      name: 'Conditions',
      sourceType: 'sql',
      sources: ['logs'],
      isVariableEnabled: true,
      variableName: 'conds',
    };
    const condition: AdhocFilterCondition = {
      key: 'ServiceName',
      operator: '!=',
      value: 'api',
    };

    it('reads conditions from an ad hoc entry with its variable name', () => {
      mockState = [{ type: 'adhoc', name: 'conds', conditions: [condition] }];

      const { result } = renderHook(() => useDashboardFilters([adhocFilter]));

      expect(result.current.adhocConditionsByFilterId.get('adhoc1')).toEqual([
        condition,
      ]);
      expect(result.current.ignoredVariableNames).toEqual([]);
    });

    it('writes and clears conditions without touching other entries', () => {
      mockState = [{ type: 'sql', condition: "environment IN ('prod')" }];
      const filters = [mockFilters[0], adhocFilter];
      const { result } = renderHook(() => useDashboardFilters(filters));

      act(() => {
        result.current.setAdhocConditions('adhoc1', [condition]);
      });
      expect(mockState).toEqual([
        { type: 'sql', condition: "environment IN ('prod')" },
        { type: 'adhoc', name: 'conds', conditions: [condition] },
      ]);

      act(() => {
        result.current.setAdhocConditions('adhoc1', []);
      });
      expect(mockState).toEqual([
        { type: 'sql', condition: "environment IN ('prod')" },
      ]);
    });

    it('drops repeated conditions on read and write', () => {
      mockState = [
        { type: 'adhoc', name: 'conds', conditions: [condition, condition] },
      ];
      const { result } = renderHook(() => useDashboardFilters([adhocFilter]));

      expect(result.current.adhocConditionsByFilterId.get('adhoc1')).toEqual([
        condition,
      ]);

      act(() => {
        result.current.setAdhocConditions('adhoc1', [condition, condition]);
      });
      expect(mockState).toEqual([
        { type: 'adhoc', name: 'conds', conditions: [condition] },
      ]);
    });

    it('ignores a write of more conditions than the URL entry can hold', () => {
      mockState = [{ type: 'adhoc', name: 'conds', conditions: [condition] }];
      const { result } = renderHook(() => useDashboardFilters([adhocFilter]));
      const conditionsUpTo = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
          ...condition,
          value: `${i}`,
        }));

      act(() => {
        result.current.setAdhocConditions(
          'adhoc1',
          conditionsUpTo(ADHOC_FILTER_MAX_CONDITIONS + 1),
        );
      });
      expect(mockState).toEqual([
        { type: 'adhoc', name: 'conds', conditions: [condition] },
      ]);

      act(() => {
        result.current.setAdhocConditions(
          'adhoc1',
          conditionsUpTo(ADHOC_FILTER_MAX_CONDITIONS),
        );
      });
      expect(mockState).toEqual([
        {
          type: 'adhoc',
          name: 'conds',
          conditions: conditionsUpTo(ADHOC_FILTER_MAX_CONDITIONS),
        },
      ]);
    });

    it('ignores a write of a condition too long for the URL entry', () => {
      mockState = [{ type: 'adhoc', name: 'conds', conditions: [condition] }];
      const { result } = renderHook(() => useDashboardFilters([adhocFilter]));

      act(() => {
        result.current.setAdhocConditions('adhoc1', [
          condition,
          { ...condition, value: 'x'.repeat(10001) },
        ]);
      });
      expect(mockState).toEqual([
        { type: 'adhoc', name: 'conds', conditions: [condition] },
      ]);
    });

    it('applies a clicked value to every target filter', () => {
      const other: AdhocDashboardFilter = {
        ...adhocFilter,
        id: 'adhoc2',
        name: 'More',
        variableName: 'more',
      };
      mockState = [{ type: 'adhoc', name: 'conds', conditions: [condition] }];
      const { result } = renderHook(() =>
        useDashboardFilters([adhocFilter, other]),
      );

      act(() => {
        result.current.applyAdhocAction(
          ['adhoc1', 'adhoc2'],
          [{ key: 'ServiceName', value: 'api' }],
          'include',
        );
      });

      const included = { key: 'ServiceName', operator: '=', value: 'api' };
      expect(mockState).toEqual([
        { type: 'adhoc', name: 'conds', conditions: [included] },
        { type: 'adhoc', name: 'more', conditions: [included] },
      ]);
    });

    it('leaves filters unchanged when a clicked value is too long', () => {
      mockState = [{ type: 'adhoc', name: 'conds', conditions: [condition] }];
      const { result } = renderHook(() => useDashboardFilters([adhocFilter]));

      act(() => {
        result.current.applyAdhocAction(
          ['adhoc1'],
          [{ key: 'ServiceName', value: 'x'.repeat(10001) }],
          'include',
        );
      });

      expect(mockState).toEqual([
        { type: 'adhoc', name: 'conds', conditions: [condition] },
      ]);
    });

    it('leaves a filter that would exceed its limit unchanged', () => {
      const full = Array.from(
        { length: ADHOC_FILTER_MAX_CONDITIONS },
        (_, i) => ({ ...condition, value: `${i}` }),
      );
      mockState = [{ type: 'adhoc', name: 'conds', conditions: full }];
      const { result } = renderHook(() => useDashboardFilters([adhocFilter]));

      act(() => {
        result.current.applyAdhocAction(
          ['adhoc1'],
          [{ key: 'ServiceName', value: 'web' }],
          'include',
        );
      });

      expect(mockState).toEqual([
        { type: 'adhoc', name: 'conds', conditions: full },
      ]);
    });

    it('keeps conditions across a write to another filter', () => {
      mockState = [{ type: 'adhoc', name: 'conds', conditions: [condition] }];
      const filters = [mockFilters[0], adhocFilter];
      const { result } = renderHook(() => useDashboardFilters(filters));

      act(() => {
        result.current.setFilterValue('filter1', ['prod']);
      });

      expect(mockState).toEqual([
        { type: 'sql', condition: "environment IN ('prod')" },
        { type: 'adhoc', name: 'conds', conditions: [condition] },
      ]);
    });

    it('exposes no variable or selection', () => {
      mockState = [{ type: 'adhoc', name: 'conds', conditions: [condition] }];

      const { result } = renderHook(() => useDashboardFilters([adhocFilter]));

      expect(result.current.variables).toEqual([]);
      expect(result.current.selectionByFilterId.size).toBe(0);
    });

    describe('broadcast', () => {
      const conditionSql = "toString(ServiceName) != 'api'";

      it("applies conditions to tiles on the filter's sources only", () => {
        mockState = [{ type: 'adhoc', name: 'conds', conditions: [condition] }];

        const { result } = renderHook(() => useDashboardFilters([adhocFilter]));

        expect(
          conditionsFor(result.current.getFilterQueriesForSource('logs')),
        ).toEqual([conditionSql]);
        expect(result.current.getFilterQueriesForSource('traces')).toEqual([]);
        expect(result.current.getFilterQueriesForSource(undefined)).toEqual([]);
      });

      it('applies conditions to appliesToSourceIds over sources', () => {
        mockState = [{ type: 'adhoc', name: 'conds', conditions: [condition] }];
        const filters = [{ ...adhocFilter, appliesToSourceIds: ['traces'] }];

        const { result } = renderHook(() => useDashboardFilters(filters));

        expect(result.current.getFilterQueriesForSource('logs')).toEqual([]);
        expect(
          conditionsFor(result.current.getFilterQueriesForSource('traces')),
        ).toEqual([conditionSql]);
      });

      describe('PromQL', () => {
        const promqlFilter: AdhocDashboardFilter = {
          ...adhocFilter,
          sourceType: 'promql',
          sources: ['prom'],
        };
        const jobMatcher = 'job="api"';

        beforeEach(() => {
          mockState = [
            {
              type: 'adhoc',
              name: 'conds',
              conditions: [{ key: 'job', operator: '=', value: 'api' }],
            },
          ];
        });

        it("applies conditions as label matchers to the filter's sources only", () => {
          const { result } = renderHook(() =>
            useDashboardFilters([promqlFilter]),
          );

          expect(result.current.getFilterQueriesForSource('prom')).toEqual([
            { type: 'promql', condition: jobMatcher },
          ]);
          expect(result.current.getFilterQueriesForSource('prom2')).toEqual([]);
          expect(result.current.getFilterQueriesForSource(undefined)).toEqual(
            [],
          );
        });

        it('applies conditions to appliesToSourceIds over sources', () => {
          const filters = [{ ...promqlFilter, appliesToSourceIds: ['prom2'] }];

          const { result } = renderHook(() => useDashboardFilters(filters));

          expect(result.current.getFilterQueriesForSource('prom')).toEqual([]);
          expect(
            conditionsFor(result.current.getFilterQueriesForSource('prom2')),
          ).toEqual([jobMatcher]);
        });

        it('combines conditions across filters, deduplicated', () => {
          mockState = [
            {
              type: 'adhoc',
              name: 'conds',
              conditions: [{ key: 'job', operator: '=', value: 'api' }],
            },
            {
              type: 'adhoc',
              name: 'conds2',
              conditions: [
                { key: 'job', operator: '=', value: 'api' },
                { key: 'env', operator: '!=', value: 'dev' },
              ],
            },
          ];
          const filters = [
            promqlFilter,
            { ...promqlFilter, id: 'adhoc2', variableName: 'conds2' },
          ];

          const { result } = renderHook(() => useDashboardFilters(filters));

          expect(
            conditionsFor(result.current.getFilterQueriesForSource('prom')),
          ).toEqual([jobMatcher, 'env!="dev"']);
        });

        it('skips conditions PromQL cannot express rather than throwing', () => {
          // Kept from before the filter was switched from SQL to PromQL
          mockState = [
            {
              type: 'adhoc',
              name: 'conds',
              conditions: [
                { key: 'job', operator: 'LIKE', value: '%api%' },
                { key: 'job', operator: '=', value: 'api' },
              ],
            },
          ];

          const { result } = renderHook(() =>
            useDashboardFilters([promqlFilter]),
          );

          expect(result.current.broadcastedFilters).toEqual([]);
          expect(
            conditionsFor(result.current.getFilterQueriesForSource('prom')),
          ).toEqual([jobMatcher]);
        });

        it('leaves them out of the unscoped broadcast filters', () => {
          const { result } = renderHook(() =>
            useDashboardFilters([promqlFilter]),
          );

          expect(result.current.broadcastedFilters).toEqual([]);
        });
      });

      it('combines conditions with other filters, deduplicated', () => {
        mockState = [
          { type: 'sql', condition: "environment IN ('production')" },
          { type: 'adhoc', name: 'conds', conditions: [condition] },
          { type: 'adhoc', name: 'conds2', conditions: [condition] },
        ];
        const filters: DashboardFilter[] = [
          mockFilters[0],
          adhocFilter,
          { ...adhocFilter, id: 'adhoc2', variableName: 'conds2' },
        ];

        const { result } = renderHook(() => useDashboardFilters(filters));

        expect(
          conditionsFor(result.current.getFilterQueriesForSource('logs')),
        ).toEqual(["toString(environment) IN ('production')", conditionSql]);
      });
    });

    it('lists an ad hoc entry naming no declared filter as ignored', () => {
      mockState = [{ type: 'adhoc', name: 'renamed', conditions: [condition] }];

      const { result } = renderHook(() => useDashboardFilters([adhocFilter]));

      expect(result.current.adhocConditionsByFilterId.size).toBe(0);
      expect(result.current.ignoredVariableNames).toEqual(['renamed']);
    });
  });

  describe('unsatisfiedRequiredFilters', () => {
    const required = (
      overrides: Partial<QueryExpressionDashboardFilter> = {},
    ): QueryExpressionDashboardFilter => ({
      ...mockFilters[0],
      minSelections: 1,
      ...overrides,
    });

    it('is empty when nothing is required', () => {
      const { result } = renderHook(() => useDashboardFilters(mockFilters));

      expect(result.current.unsatisfiedRequiredFilters).toEqual([]);
    });

    it('reports a required filter with no selection', () => {
      const { result } = renderHook(() =>
        useDashboardFilters([required(), mockFilters[1]]),
      );

      expect(result.current.unsatisfiedRequiredFilters.map(f => f.id)).toEqual([
        'filter1',
      ]);
    });

    it('clears once an expression-keyed value arrives', () => {
      const filters = [required()];
      const { result, rerender } = renderHook(() =>
        useDashboardFilters(filters),
      );

      act(() => {
        result.current.setFilterValue('filter1', ['prod']);
      });
      rerender();

      expect(result.current.unsatisfiedRequiredFilters).toEqual([]);
    });

    it('clears once a variable-keyed value arrives', () => {
      const filters = [
        required({ isVariableEnabled: true, variableName: 'env' }),
      ];
      const { result, rerender } = renderHook(() =>
        useDashboardFilters(filters),
      );

      act(() => {
        result.current.setFilterValue('filter1', ['prod']);
      });
      rerender();

      expect(mockState).toEqual([
        { type: 'variable', name: 'env', values: ['prod'] },
      ]);
      expect(result.current.unsatisfiedRequiredFilters).toEqual([]);
    });

    // An exclusion narrows the data but chooses nothing, so it cannot satisfy
    // "at least one value selected".
    it('still reports a filter whose only value is an exclusion', () => {
      mockState = [{ type: 'sql', condition: "environment NOT IN ('dev')" }];

      const { result } = renderHook(() => useDashboardFilters([required()]));

      expect(selectionFor(result, 'filter1')?.excluded.size).toBe(1);
      expect(result.current.unsatisfiedRequiredFilters.map(f => f.id)).toEqual([
        'filter1',
      ]);
    });

    it('reports every unsatisfied filter in declaration order', () => {
      const { result } = renderHook(() =>
        useDashboardFilters([
          required({ id: 'filter1' }),
          mockFilters[1],
          required({ ...mockFilters[2], minSelections: 1 }),
        ]),
      );

      expect(result.current.unsatisfiedRequiredFilters.map(f => f.id)).toEqual([
        'filter1',
        'filter3',
      ]);
    });
  });
  describe('data source variables', () => {
    const expandSql = (template: string, variables: ChartVariable[]) =>
      substituteVariables(template, { variables, inputLanguage: 'sql' });

    const dataSourceFilter: DashboardFilter = {
      id: 'ds',
      type: 'DATA_SOURCE',
      name: 'Logs source',
      variableName: 'logs',
      allowedSourceKinds: [SourceKind.Log],
      minSelections: 1,
      maxSelections: 1,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
    };
    const scopedFilter: DashboardFilter = {
      id: 'svc',
      type: 'QUERY_EXPRESSION',
      name: 'Service',
      expression: 'ServiceName',
      source: '$logs',
      appliesToSourceIds: ['$logs'],
    };
    const logsSources = [
      {
        id: 'src-1',
        name: 'My logs',
        kind: SourceKind.Log,
        connection: 'conn-1',
        from: { databaseName: 'default', tableName: 'otel_logs' },
      },
    ];

    it('exposes the selected source by variable name', () => {
      mockState = [{ type: 'variable', name: 'logs', values: ['src-1'] }];
      const { result } = renderHook(() =>
        useDashboardFilters([dataSourceFilter]),
      );

      expect(result.current.referenceVariableValues).toEqual(
        new Map([['logs', 'src-1']]),
      );
      expect(result.current.ignoredVariableNames).toEqual([]);
    });

    it('blocks tiles while the selected source is loading', () => {
      mockState = [{ type: 'variable', name: 'logs', values: ['src-1'] }];
      const { result, rerender } = renderHook(
        ({ sources }: { sources?: typeof logsSources }) =>
          useDashboardFilters([dataSourceFilter], { sources }),
        { initialProps: {} },
      );

      expect(expandSql('FROM $logs', result.current.variables)).toBe('FROM ');
      expect(result.current.unsatisfiedRequiredFilters.map(f => f.id)).toEqual([
        'ds',
      ]);

      rerender({ sources: logsSources });
      expect(result.current.unsatisfiedRequiredFilters).toEqual([]);
    });

    it('blocks tiles while the selected connection is unknown', () => {
      const connectionFilter: DashboardFilter = {
        id: 'conn',
        type: 'CONNECTION',
        name: 'Cluster',
        variableName: 'cluster',
        minSelections: 1,
        maxSelections: 1,
        isBroadcastEnabled: false,
        isVariableEnabled: true,
      };
      mockState = [{ type: 'variable', name: 'cluster', values: ['conn-c'] }];
      const { result } = renderHook(() =>
        useDashboardFilters([connectionFilter], {
          connections: [{ id: 'conn-a', name: 'Cluster A' }],
        }),
      );

      expect(result.current.unsatisfiedRequiredFilters.map(f => f.id)).toEqual([
        'conn',
      ]);
    });

    it('exposes the selected source to text references', () => {
      mockState = [{ type: 'variable', name: 'logs', values: ['src-1'] }];
      const { result } = renderHook(() =>
        useDashboardFilters([dataSourceFilter], {
          sources: [
            {
              id: 'src-1',
              name: 'My logs',
              kind: SourceKind.Log,
              connection: 'conn-1',
              from: { databaseName: 'default', tableName: 'otel_logs' },
            },
          ],
        }),
      );

      expect(
        expandSql('SELECT ${logs.name} FROM $logs', result.current.variables),
      ).toBe("SELECT 'My logs' FROM `default`.`otel_logs`");
    });

    it('exposes connection variables and resolves filter connections', () => {
      const connectionFilter: DashboardFilter = {
        id: 'conn',
        type: 'CONNECTION',
        name: 'Cluster',
        variableName: 'cluster',
        minSelections: 1,
        maxSelections: 1,
        isBroadcastEnabled: false,
        isVariableEnabled: true,
      };
      const limitedFilter: DashboardFilter = {
        ...dataSourceFilter,
        connection: '$cluster',
      };
      mockState = [{ type: 'variable', name: 'cluster', values: ['conn-1'] }];
      const { result } = renderHook(() =>
        useDashboardFilters([connectionFilter, limitedFilter]),
      );

      expect(result.current.referenceVariableValues.get('cluster')).toBe(
        'conn-1',
      );
      expect(result.current.resolvedFilters[1]).toMatchObject({
        connection: 'conn-1',
      });
      expect(result.current.variables.map(({ name }) => name)).toEqual([
        'cluster',
        'logs',
      ]);
    });

    describe('a selection the variable no longer offers', () => {
      const connectionFilter: DashboardFilter = {
        id: 'conn',
        type: 'CONNECTION',
        name: 'Cluster',
        variableName: 'cluster',
        minSelections: 1,
        maxSelections: 1,
        isBroadcastEnabled: false,
        isVariableEnabled: true,
      };
      const scopedFilter: DashboardFilter = {
        ...dataSourceFilter,
        connection: '$cluster',
      };
      const sources = [
        {
          id: 'logs-a',
          name: 'Logs A',
          kind: SourceKind.Log,
          connection: 'conn-a',
          from: { databaseName: 'default', tableName: 'logs' },
        },
        {
          id: 'traces-a',
          name: 'Traces A',
          kind: SourceKind.Trace,
          connection: 'conn-a',
          from: { databaseName: 'default', tableName: 'logs' },
        },
      ];
      const render = (
        filters: DashboardFilter[],
        selection: { cluster?: string; logs: string },
      ) => {
        mockState = [
          ...(selection.cluster
            ? [
                {
                  type: 'variable' as const,
                  name: 'cluster',
                  values: [selection.cluster],
                },
              ]
            : []),
          { type: 'variable', name: 'logs', values: [selection.logs] },
        ];
        return renderHook(() =>
          useDashboardFilters(filters, {
            sources,
            connections: [
              { id: 'conn-a', name: 'Cluster A' },
              { id: 'conn-b', name: 'Cluster B' },
            ],
          }),
        ).result.current;
      };

      it('applies a source on the selected connection', () => {
        const result = render([connectionFilter, scopedFilter], {
          cluster: 'conn-a',
          logs: 'logs-a',
        });
        expect(result.referenceVariableValues.get('logs')).toBe('logs-a');
        expect(result.unsatisfiedRequiredFilters).toEqual([]);
      });

      it('drops a source on another connection than the selected one', () => {
        const result = render([connectionFilter, scopedFilter], {
          cluster: 'conn-b',
          logs: 'logs-a',
        });
        expect(result.referenceVariableValues.get('logs')).toBeUndefined();
        expect(result.selectionByFilterId.has('ds')).toBe(false);
        expect(result.unsatisfiedRequiredFilters.map(f => f.id)).toEqual([
          'ds',
        ]);
      });

      it('drops a source while its connection variable is unselected', () => {
        const result = render([connectionFilter, scopedFilter], {
          logs: 'logs-a',
        });
        expect(result.referenceVariableValues.get('logs')).toBeUndefined();
      });

      it('drops a source of a kind the variable does not offer', () => {
        const result = render([dataSourceFilter], { logs: 'traces-a' });
        expect(result.referenceVariableValues.get('logs')).toBeUndefined();
      });

      it('drops a source that no longer exists', () => {
        const result = render([dataSourceFilter], { logs: 'deleted' });
        expect(result.referenceVariableValues.get('logs')).toBeUndefined();
      });
    });

    describe('a regex', () => {
      const envFilter: StaticListDashboardFilter = {
        id: 'env',
        type: 'STATIC_LIST',
        name: 'Env',
        variableName: 'env',
        options: ['prod', 'dev'],
        isBroadcastEnabled: false,
        isVariableEnabled: true,
      };
      const connectionFilter: DashboardFilter = {
        id: 'conn',
        type: 'CONNECTION',
        name: 'Cluster',
        variableName: 'cluster',
        minSelections: 1,
        maxSelections: 1,
        isBroadcastEnabled: false,
        isVariableEnabled: true,
      };
      const source = (id: string, name: string, connection: string) => ({
        id,
        name,
        kind: SourceKind.Log,
        connection,
        from: { databaseName: 'default', tableName: id },
      });
      const sources = [
        source('prod-logs', 'prod logs', 'conn-prod'),
        source('dev-logs', 'dev logs', 'conn-dev'),
      ];
      const connections = [
        { id: 'conn-prod', name: 'prod cluster' },
        { id: 'conn-dev', name: 'dev cluster' },
      ];
      const render = (
        filters: DashboardFilter[],
        selections: Record<string, string>,
      ) => {
        mockState = Object.entries(selections).map(([name, value]) => ({
          type: 'variable' as const,
          name,
          values: [value],
        }));
        return renderHook(() =>
          useDashboardFilters(filters, { sources, connections }),
        ).result.current;
      };

      it('keeps a source whose name matches with the other variables substituted', () => {
        const result = render(
          [
            envFilter,
            {
              ...dataSourceFilter,
              optionsFilter: regexOptionsFilter('^$env '),
            },
          ],
          { env: 'prod', logs: 'prod-logs' },
        );
        expect(result.referenceVariableValues.get('logs')).toBe('prod-logs');
        expect(result.optionRegexByFilterId.get('ds')).toEqual({
          kind: 'ready',
          regex: /^(?:prod) /i,
        });
      });

      it("drops a source whose name doesn't match", () => {
        const result = render(
          [
            envFilter,
            {
              ...dataSourceFilter,
              optionsFilter: regexOptionsFilter('^$env '),
            },
          ],
          { env: 'prod', logs: 'dev-logs' },
        );
        expect(result.referenceVariableValues.get('logs')).toBeUndefined();
        expect(result.unsatisfiedRequiredFilters.map(f => f.id)).toEqual([
          'ds',
        ]);
      });

      it('matches case only when the variable asks to', () => {
        const filters = (matchCase: boolean) => [
          envFilter,
          {
            ...dataSourceFilter,
            optionsFilter: regexOptionsFilter(
              matchCase ? '/^PROD /' : '^PROD ',
            ),
          },
        ];
        const selections = { env: 'prod', logs: 'prod-logs' };
        expect(
          render(filters(false), selections).referenceVariableValues.get(
            'logs',
          ),
        ).toBe('prod-logs');
        expect(
          render(filters(true), selections).referenceVariableValues.get('logs'),
        ).toBeUndefined();
      });

      it('drops a connection, and the sources limited to it, when it stops matching', () => {
        const result = render(
          [
            envFilter,
            {
              ...connectionFilter,
              optionsFilter: regexOptionsFilter('^$env '),
            },
            { ...dataSourceFilter, connection: '$cluster' },
          ],
          { env: 'dev', cluster: 'conn-prod', logs: 'prod-logs' },
        );
        expect(result.referenceVariableValues.get('cluster')).toBeUndefined();
        expect(result.referenceVariableValues.get('logs')).toBeUndefined();
      });

      it('reads a variable declared after it', () => {
        const result = render(
          [
            {
              ...dataSourceFilter,
              optionsFilter: regexOptionsFilter('^${cluster.name}'),
            },
            connectionFilter,
          ],
          { cluster: 'conn-prod', logs: 'dev-logs' },
        );
        expect(result.optionRegexByFilterId.get('ds')).toEqual({
          kind: 'ready',
          regex: /^(?:prod cluster)/i,
        });
        expect(result.referenceVariableValues.get('logs')).toBeUndefined();
      });

      it('offers nothing while a variable it reads is unselected', () => {
        const result = render(
          [
            connectionFilter,
            {
              ...dataSourceFilter,
              optionsFilter: regexOptionsFilter('^${cluster.name}'),
            },
          ],
          { logs: 'prod-logs' },
        );
        expect(result.optionRegexByFilterId.get('ds')).toEqual({
          kind: 'pending',
          variables: ['cluster'],
        });
        expect(result.referenceVariableValues.get('logs')).toBeUndefined();
      });

      it('restores the selection once the variable it reads is selected', () => {
        const filters = [
          envFilter,
          {
            ...dataSourceFilter,
            optionsFilter: regexOptionsFilter('^${env:csv} '),
          },
        ];
        mockState = [{ type: 'variable', name: 'logs', values: ['dev-logs'] }];
        const { result, rerender } = renderHook(() =>
          useDashboardFilters(filters, { sources, connections }),
        );
        expect(result.current.referenceVariableValues.get('logs')).toBe(
          undefined,
        );

        mockState = [
          { type: 'variable', name: 'env', values: ['dev'] },
          { type: 'variable', name: 'logs', values: ['dev-logs'] },
        ];
        rerender();
        expect(result.current.referenceVariableValues.get('logs')).toBe(
          'dev-logs',
        );
      });

      describe('reading "All" on a SQL query variable', () => {
        const sqlEnvFilter: DashboardFilter = {
          id: 'env',
          type: 'SQL_QUERY',
          name: 'Env',
          variableName: 'env',
          connection: 'conn-prod',
          sqlTemplate: 'SELECT env FROM envs',
          allowAll: true,
          isBroadcastEnabled: false,
          isVariableEnabled: true,
        };
        const filters = [
          sqlEnvFilter,
          { ...dataSourceFilter, optionsFilter: regexOptionsFilter('^$env ') },
        ];
        const renderWithAll = (
          allOptions?: ReadonlyMap<string, string[]>,
          allFailures?: ReadonlyMap<string, string>,
        ) => {
          mockState = [
            { type: 'variable', name: 'env', values: [], all: true },
            { type: 'variable', name: 'logs', values: ['dev-logs'] },
          ];
          return renderHook(() =>
            useDashboardFilters(filters, {
              sources,
              connections,
              allOptions,
              allFailures,
            }),
          ).result.current;
        };

        it('offers nothing when the options fail to load', () => {
          const result = renderWithAll(
            undefined,
            new Map([['env', 'Too many options.']]),
          );
          expect(result.optionRegexByFilterId.get('ds')).toMatchObject({
            kind: 'unavailable',
          });
          expect(result.referenceVariableValues.get('logs')).toBeUndefined();
        });

        it('keeps the selection while the options load', () => {
          const result = renderWithAll();
          expect(result.optionRegexByFilterId.get('ds')).toEqual({
            kind: 'loading',
            variables: ['env'],
          });
          expect(result.referenceVariableValues.get('logs')).toBe('dev-logs');
        });

        it('applies once the options load, even to none', () => {
          const result = renderWithAll(new Map([['env', []]]));
          expect(result.optionRegexByFilterId.get('ds')).toMatchObject({
            kind: 'ready',
          });
          expect(result.referenceVariableValues.get('logs')).toBe('dev-logs');
        });

        it('matches only the loaded options', () => {
          const result = renderWithAll(new Map([['env', ['prod']]]));
          expect(result.optionRegexByFilterId.get('ds')).toEqual({
            kind: 'ready',
            regex: /^(?:prod) /i,
          });
          expect(result.referenceVariableValues.get('logs')).toBeUndefined();
        });
      });
    });

    describe('a selection by name', () => {
      const connectionFilter: DashboardFilter = {
        id: 'conn',
        type: 'CONNECTION',
        name: 'Cluster',
        variableName: 'cluster',
        minSelections: 1,
        maxSelections: 1,
        isBroadcastEnabled: false,
        isVariableEnabled: true,
      };
      const scopedFilter: DashboardFilter = {
        ...dataSourceFilter,
        connection: '$cluster',
      };
      const connections = [
        { id: 'conn-a', name: 'Cluster A' },
        { id: 'conn-b', name: 'Cluster B' },
      ];
      const sources = [
        {
          id: 'logs-a',
          name: 'Logs',
          kind: SourceKind.Log,
          connection: 'conn-a',
          from: { databaseName: 'default', tableName: 'logs' },
        },
        {
          id: 'logs-b',
          name: 'Logs',
          kind: SourceKind.Log,
          connection: 'conn-b',
          from: { databaseName: 'default', tableName: 'logs' },
        },
        {
          id: 'traces-a',
          name: 'Traces',
          kind: SourceKind.Trace,
          connection: 'conn-a',
          from: { databaseName: 'default', tableName: 'logs' },
        },
      ];
      const render = (
        filters: DashboardFilter[],
        selection: { cluster?: string; logs?: string },
      ) => {
        mockState = Object.entries(selection).map(([name, value]) => ({
          type: 'variable' as const,
          name,
          values: [value],
        }));
        return renderHook(() =>
          useDashboardFilters(filters, { sources, connections }),
        ).result.current;
      };

      it('resolves a source name to its ID', () => {
        const result = render([dataSourceFilter], { logs: 'logs' });
        expect(result.referenceVariableValues.get('logs')).toBe('logs-a');
        expect(result.selectionByFilterId.get('ds')?.included).toEqual(
          new Set(['logs-a']),
        );
      });

      it('resolves a connection name to its ID', () => {
        const result = render([connectionFilter], { cluster: 'Cluster B' });
        expect(result.referenceVariableValues.get('cluster')).toBe('conn-b');
      });

      it("matches a source name on the selected connection's sources only", () => {
        const result = render([connectionFilter, scopedFilter], {
          cluster: 'Cluster B',
          logs: 'Logs',
        });
        expect(result.referenceVariableValues.get('logs')).toBe('logs-b');
        expect(result.resolvedFilters[1]).toMatchObject({
          connection: 'conn-b',
        });
      });

      it('drops a name the variable does not offer', () => {
        const result = render([dataSourceFilter], { logs: 'Traces' });
        expect(result.referenceVariableValues.get('logs')).toBeUndefined();
        expect(result.selectionByFilterId.has('ds')).toBe(false);
      });

      it('keeps an unmatched connection value as written', () => {
        const result = render([connectionFilter], { cluster: 'conn-c' });
        expect(result.referenceVariableValues.get('cluster')).toBe('conn-c');
      });
    });

    it('is a required filter while unselected', () => {
      const { result } = renderHook(() =>
        useDashboardFilters([dataSourceFilter]),
      );

      expect(result.current.referenceVariableValues).toEqual(
        new Map([['logs', undefined]]),
      );
      expect(result.current.unsatisfiedRequiredFilters).toEqual([
        dataSourceFilter,
      ]);
    });

    it('reports an unmet required filter scoped to the variable with its selected source', () => {
      mockState = [{ type: 'variable', name: 'logs', values: ['src-1'] }];
      const { result } = renderHook(() =>
        useDashboardFilters(
          [dataSourceFilter, { ...scopedFilter, minSelections: 1 }],
          { sources: logsSources },
        ),
      );

      expect(result.current.unsatisfiedRequiredFilters).toEqual([
        expect.objectContaining({
          id: 'svc',
          source: 'src-1',
          appliesToSourceIds: ['src-1'],
        }),
      ]);
    });

    it('broadcasts a filter scoped to the variable onto its selected source', () => {
      mockState = [{ type: 'variable', name: 'logs', values: ['src-1'] }];
      const { result, rerender } = renderHook(() =>
        useDashboardFilters([dataSourceFilter, scopedFilter]),
      );
      act(() => {
        result.current.setFilterValue('svc', ['api']);
      });
      rerender();

      expect(
        conditionsFor(result.current.getFilterQueriesForSource('src-1')),
      ).toEqual(["toString(ServiceName) IN ('api')"]);
      expect(result.current.getFilterQueriesForSource('src-2')).toEqual([]);
    });

    it("leaves a filter unresolved while the variable selects a source it can't use", () => {
      const logsOrMetrics: DashboardFilter = {
        ...dataSourceFilter,
        allowedSourceKinds: [SourceKind.Log, SourceKind.Metric],
      };
      const adhocFilter: DashboardFilter = {
        id: 'adhoc',
        type: 'ADHOC',
        name: 'Conditions',
        sourceType: 'sql',
        sources: ['$logs'],
        isBroadcastEnabled: true,
        isVariableEnabled: true,
      };
      const sources = [
        {
          id: 'metric-1',
          name: 'Metrics',
          kind: SourceKind.Metric,
          connection: 'conn-a',
          from: { databaseName: 'default', tableName: 'logs' },
        },
      ];
      mockState = [{ type: 'variable', name: 'logs', values: ['metric-1'] }];
      const { result } = renderHook(() =>
        useDashboardFilters([logsOrMetrics, scopedFilter, adhocFilter], {
          sources,
        }),
      );

      expect(result.current.resolvedFilters[1]).toMatchObject({
        source: 'metric-1',
      });
      expect(result.current.resolvedFilters[2]).toMatchObject({
        sources: ['$logs'],
      });
      expect(result.current.unresolvedReferenceVariablesByFilterId).toEqual(
        new Map([['adhoc', ['logs']]]),
      );
      expect(result.current.incompatibleReferenceVariablesByFilterId).toEqual(
        new Map([['adhoc', ['logs']]]),
      );
    });
  });
});
