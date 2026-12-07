import { useMemo, useState } from 'react';
import {
  getFilterVariableName,
  isSqlQueryFilter,
} from '@hyperdx/common-utils/dist/filters';
import {
  BroadcastFilter,
  ChartVariable,
  DashboardFilter,
  SqlQueryDashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import { getAllSelectionDependencies } from '@hyperdx/common-utils/dist/variables';
import {
  expandAllSelections,
  getAllOptionsLoopErrors,
} from '@hyperdx/common-utils/dist/variableSelection';

import {
  getAllOptionsOutcomes,
  sameOptions,
  summarizeAllOptionsOutcomes,
  UnavailableVariable,
} from './allOptionsOutcomes';
import { useSqlQueryFilterValues } from './useSqlQueryFilterValues';

const NO_OPTIONS: ReadonlyMap<string, string[]> = new Map();

/**
 * Expand "All" on SQL query filter variables with the options each filter's
 * query returns, for tiles and for other filters' dropdown queries. A query
 * that references another "All" waits for its options. Filters whose queries
 * reference each other in a loop with "All" are disabled instead. Runs the
 * same queries as the filter bar, so they share results, but doesn't depend
 * on it, since kiosk mode hides it.
 *
 * Every dashboard refresh moves the time range, and the options refetch then,
 * even for a query that ignores the time range, so "All" picks up new values.
 */
export function useExpandedSqlQueryVariables({
  filters,
  unresolvedReferenceVariablesByFilterId,
  variables,
  dateRange,
  getDashboardFilters,
}: {
  /** The dashboard's filters, with source and connection references resolved. */
  filters: DashboardFilter[];
  unresolvedReferenceVariablesByFilterId?: ReadonlyMap<string, string[]>;
  variables: ChartVariable[] | undefined;
  dateRange: [Date, Date];
  getDashboardFilters?: (sourceId: string) => BroadcastFilter[];
}): {
  /** The variables with every loaded "All" expanded. */
  variables: ChartVariable[] | undefined;
  /** Variables tiles can't use yet, or at all, keyed by variable name. */
  unavailableVariables: ReadonlyMap<string, UnavailableVariable>;
  /** Filters whose dropdown query can't run yet, or at all, by filter ID. */
  unavailableByFilterId: ReadonlyMap<string, UnavailableVariable>;
  /**
   * Warnings for variables whose "All" expanded from an options list that may
   * be incomplete, keyed by variable name. Tiles still run.
   */
  variableWarnings: ReadonlyMap<string, string>;
} {
  const loopErrors = useMemo(
    () =>
      new Map(
        [...getAllOptionsLoopErrors(filters)].map(([filter, message]) => [
          filter.id,
          message,
        ]),
      ),
    [filters],
  );

  const allNames = useMemo(
    () =>
      new Set(
        variables?.filter(variable => variable.all).map(({ name }) => name),
      ),
    [variables],
  );
  const allFilters = useMemo(() => {
    const byName = new Map<string, SqlQueryDashboardFilter>();
    for (const filter of filters.filter(isSqlQueryFilter)) {
      const name = getFilterVariableName(filter);
      if (name && allNames.has(name)) byName.set(name, filter);
    }
    return byName;
  }, [filters, allNames]);

  const dependenciesByName = useMemo(
    () =>
      new Map(
        [...allFilters].map(([name, filter]) => [
          name,
          getAllSelectionDependencies(
            filter.sqlTemplate,
            allFilters.keys(),
            'sql',
            allNames,
          ).filter(dependency => dependency !== name),
        ]),
      ),
    [allFilters, allNames],
  );

  // The options the queries below run with. A query waiting on another "All"
  // runs once that one's options arrive, a render later.
  const [loadedOptions, setLoadedOptions] = useState(NO_OPTIONS);

  const queries = useMemo(
    () => ({
      // A filter whose source or connection variable has no selection can't query
      filters: [...allFilters].flatMap(([name, filter]) =>
        !loopErrors.has(filter.id) &&
        !unresolvedReferenceVariablesByFilterId?.has(filter.id) &&
        (dependenciesByName.get(name) ?? []).every(dependency =>
          loadedOptions.has(dependency),
        )
          ? [filter]
          : [],
      ),
      variables: variables && expandAllSelections(variables, loadedOptions),
    }),
    [
      allFilters,
      dependenciesByName,
      loopErrors,
      loadedOptions,
      unresolvedReferenceVariablesByFilterId,
      variables,
    ],
  );

  const values = useSqlQueryFilterValues({
    ...queries,
    dateRange,
    getDashboardFilters,
    // By value, so a caller passing a new but equal range doesn't refetch
    refreshKey: `${dateRange[0].getTime()}-${dateRange[1].getTime()}`,
  });

  const outcomes = useMemo(
    () =>
      getAllOptionsOutcomes({
        allFilters,
        dependenciesByName,
        loopErrors,
        loadedOptions,
        unresolvedReferenceVariablesByFilterId,
        values,
      }),
    [
      allFilters,
      dependenciesByName,
      loopErrors,
      loadedOptions,
      unresolvedReferenceVariablesByFilterId,
      values,
    ],
  );

  // Set during render, so queries run with outdated options never commit:
  // https://react.dev/reference/react/useState#storing-information-from-previous-renders
  const nextLoadedOptions = new Map(
    [...outcomes].flatMap(([name, outcome]) =>
      'options' in outcome ? [[name, outcome.options] as const] : [],
    ),
  );
  if (!sameOptions(nextLoadedOptions, loadedOptions)) {
    setLoadedOptions(nextLoadedOptions);
  }

  return useMemo(
    () => ({
      variables: queries.variables,
      ...summarizeAllOptionsOutcomes({
        filters,
        allFilters,
        allSelectedNames: allNames,
        dependenciesByName,
        loopErrors,
        outcomes,
      }),
    }),
    [
      filters,
      allFilters,
      allNames,
      dependenciesByName,
      loopErrors,
      outcomes,
      queries,
    ],
  );
}
