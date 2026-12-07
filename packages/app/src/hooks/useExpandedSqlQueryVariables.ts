import { useMemo } from 'react';
import {
  getFilterVariableName,
  isSqlQueryFilter,
} from '@hyperdx/common-utils/dist/filters';
import {
  BroadcastFilter,
  ChartVariable,
  DashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import {
  ALL_SELECTION_MAX_OPTIONS,
  cutOffOptionsForAllMessage,
  expandAllSelections,
  tooManyOptionsForAllMessage,
} from '@hyperdx/common-utils/dist/variableSelection';

import { useSqlQueryFilterValues } from './useSqlQueryFilterValues';

/** Why a variable's "All" can't be expanded, so tiles referencing it don't run. */
export type UnavailableVariable = {
  /** True while the options load, so tiles wait rather than show an error. */
  isLoading: boolean;
  message: string;
};

/**
 * The message a tile shows instead of running, or undefined when every
 * variable it references is available. Errors win over loading.
 */
export function getUnavailableVariablesMessage(
  tileVariables: ChartVariable[] | undefined,
  unavailableVariables: ReadonlyMap<string, UnavailableVariable> | undefined,
): string | undefined {
  const unavailable = (tileVariables ?? []).flatMap(
    variable => unavailableVariables?.get(variable.name) ?? [],
  );
  const errors = unavailable.filter(({ isLoading }) => !isLoading);
  const shown = errors.length > 0 ? errors : unavailable;
  return shown.map(({ message }) => message).join(' ') || undefined;
}

/** The warnings for the variables a tile references, or undefined if none. */
export function getVariableWarningsMessage(
  tileVariables: ChartVariable[] | undefined,
  variableWarnings: ReadonlyMap<string, string> | undefined,
): string | undefined {
  return (
    (tileVariables ?? [])
      .flatMap(variable => variableWarnings?.get(variable.name) ?? [])
      .join(' ') || undefined
  );
}

/**
 * Expand "All" on SQL query filter variables with the options each filter's
 * query returns, for tiles. Dropdown queries keep "All" unexpanded, which the
 * macros treat as no constraint, so filters that reference each other don't
 * loop. Runs the same queries as the filter bar, so they share results, but
 * doesn't depend on it, since kiosk mode hides it.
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
  variables: ChartVariable[] | undefined;
  /** Variables whose "All" can't be expanded, keyed by variable name. */
  unavailableVariables: ReadonlyMap<string, UnavailableVariable>;
  /**
   * Warnings for variables whose "All" expanded from an options list that may
   * be incomplete, keyed by variable name. Tiles still run.
   */
  variableWarnings: ReadonlyMap<string, string>;
} {
  const allSelectedFilters = useMemo(() => {
    const allNames = new Set(
      variables?.filter(variable => variable.all).map(({ name }) => name),
    );
    return filters
      .filter(isSqlQueryFilter)
      .filter(filter => allNames.has(getFilterVariableName(filter) ?? ''));
  }, [filters, variables]);

  // A filter whose source or connection variable has no selection can't query
  const queryableFilters = useMemo(
    () =>
      allSelectedFilters.filter(
        filter => !unresolvedReferenceVariablesByFilterId?.has(filter.id),
      ),
    [allSelectedFilters, unresolvedReferenceVariablesByFilterId],
  );

  const { data, erroredFilterIds, filterErrorMessages } =
    useSqlQueryFilterValues({
      filters: queryableFilters,
      dateRange,
      variables,
      getDashboardFilters,
      // By value, so a caller passing a new but equal range doesn't refetch
      refreshKey: `${dateRange[0].getTime()}-${dateRange[1].getTime()}`,
    });

  return useMemo(() => {
    const optionsByVariableName = new Map<string, string[]>();
    const unavailableVariables = new Map<string, UnavailableVariable>();
    const variableWarnings = new Map<string, string>();
    for (const filter of allSelectedFilters) {
      const name = getFilterVariableName(filter) ?? '';
      const unresolved = unresolvedReferenceVariablesByFilterId?.get(filter.id);
      const result = data.get(filter.id);
      const error = filterErrorMessages.get(filter.id);
      if (unresolved) {
        const names = unresolved.map(variable => `$${variable}`).join(', ');
        unavailableVariables.set(name, {
          isLoading: false,
          message: `Select a value for ${names} to load the options for ${filter.name}.`,
        });
      } else if (erroredFilterIds.has(filter.id)) {
        unavailableVariables.set(name, {
          isLoading: false,
          message: `Couldn't load the options for ${filter.name}${error ? `: ${error}` : '.'}`,
        });
      } else if (!result || result.isLoading) {
        unavailableVariables.set(name, {
          isLoading: true,
          message: `Loading the options for ${filter.name}…`,
        });
      } else if (result.values.length > ALL_SELECTION_MAX_OPTIONS) {
        unavailableVariables.set(name, {
          isLoading: false,
          message: tooManyOptionsForAllMessage(filter.name),
        });
      } else {
        optionsByVariableName.set(name, result.values);
        if (result.isCutOff) {
          variableWarnings.set(name, cutOffOptionsForAllMessage(filter.name));
        }
      }
    }
    return {
      variables:
        variables && expandAllSelections(variables, optionsByVariableName),
      unavailableVariables,
      variableWarnings,
    };
  }, [
    allSelectedFilters,
    unresolvedReferenceVariablesByFilterId,
    data,
    erroredFilterIds,
    filterErrorMessages,
    variables,
  ]);
}
