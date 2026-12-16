import {
  getFilterValuesTemplate,
  getFilterVariableName,
  isFilterReferenceableVariable,
} from '@hyperdx/common-utils/dist/filters';
import {
  ChartVariable,
  DashboardFilter,
  SqlQueryDashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import { getAllSelectionDependencies } from '@hyperdx/common-utils/dist/variables';
import {
  ALL_SELECTION_MAX_OPTIONS,
  cutOffOptionsForAllMessage,
  noOptionsForAllMessage,
  tooManyOptionsForAllMessage,
} from '@hyperdx/common-utils/dist/variableSelection';

import { DashboardFilterValuesResult } from './useDashboardFilterValues';

/** Why a variable's "All" can't be expanded, so tiles referencing it don't run. */
export type UnavailableVariable = {
  /** True while the options load, so tiles wait rather than show an error. */
  isLoading: boolean;
  message: string;
};

/** An "All" variable's options, or why they're unavailable. */
export type AllOptionsOutcome =
  | { options: string[]; isCutOff: boolean }
  | { unavailable: UnavailableVariable };

/** The one to show of several unavailable variables: errors win over loading. */
function pickUnavailable(
  unavailable: UnavailableVariable[],
): UnavailableVariable | undefined {
  const errors = unavailable.filter(({ isLoading }) => !isLoading);
  const shown = errors.length > 0 ? errors : unavailable;
  if (shown.length === 0) return undefined;
  const messages = new Set(shown.map(({ message }) => message));
  return { isLoading: errors.length === 0, message: [...messages].join(' ') };
}

/**
 * The message a tile shows instead of running, or undefined when every
 * variable it references is available. Errors win over loading.
 */
export function getUnavailableVariablesMessage(
  tileVariables: ChartVariable[] | undefined,
  unavailableVariables: ReadonlyMap<string, UnavailableVariable> | undefined,
): string | undefined {
  return pickUnavailable(
    (tileVariables ?? []).flatMap(
      variable => unavailableVariables?.get(variable.name) ?? [],
    ),
  )?.message;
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

const sameValues = (a: string[] | undefined, b: string[] | undefined) =>
  !!a && a.length === b?.length && a.every((value, i) => value === b[i]);

export const sameOptions = (
  a: ReadonlyMap<string, string[]>,
  b: ReadonlyMap<string, string[]>,
) =>
  a.size === b.size &&
  [...a].every(([name, options]) => sameValues(options, b.get(name)));

/** What "All" selections expanded to, for regexes that read them. */
export type AllSelectionOutcomes = {
  /** The options each loaded "All" selection expanded to, by variable name. */
  options: ReadonlyMap<string, string[]>;
  /** Why each "All" selection that can't load its options can't, by variable name. */
  failures: ReadonlyMap<string, string>;
};

/**
 * Each "All" selection's options, or why they can't be loaded. One still
 * loading is in neither, since its empty values mean "not loaded" rather
 * than "no options".
 */
export function getAllSelectionOutcomes(
  variables: ChartVariable[] | undefined,
  unavailableVariables: ReadonlyMap<string, UnavailableVariable>,
): AllSelectionOutcomes {
  const options = new Map<string, string[]>();
  const failures = new Map<string, string>();
  for (const variable of variables ?? []) {
    if (!variable.all) continue;
    const unavailable = unavailableVariables.get(variable.name);
    if (unavailable == null) options.set(variable.name, variable.values);
    else if (!unavailable.isLoading) {
      failures.set(variable.name, unavailable.message);
    }
  }
  return { options, failures };
}

export const sameAllSelectionOutcomes = (
  a: AllSelectionOutcomes,
  b: AllSelectionOutcomes,
) =>
  sameOptions(a.options, b.options) &&
  a.failures.size === b.failures.size &&
  [...a.failures].every(([name, message]) => b.failures.get(name) === message);

const unavailable = (
  isLoading: boolean,
  message: string,
): AllOptionsOutcome => ({ unavailable: { isLoading, message } });

/**
 * Each "All" variable's outcome, by variable name. A query's result counts
 * only once it has run with its dependencies' current options.
 */
export function getAllOptionsOutcomes({
  allFilters,
  dependenciesByName,
  loopErrors,
  loadedOptions,
  unresolvedReferenceVariablesByFilterId,
  values: { data, erroredFilterIds, filterErrorMessages },
}: {
  /** SQL query filters with "All" selected, by variable name. */
  allFilters: ReadonlyMap<string, SqlQueryDashboardFilter>;
  /** The other "All" variables each one's options query needs, by variable name. */
  dependenciesByName: ReadonlyMap<string, string[]>;
  /** From `getAllOptionsLoopErrors`, by filter ID. */
  loopErrors: ReadonlyMap<string, string>;
  /** The options the queries ran with, by variable name. */
  loadedOptions: ReadonlyMap<string, string[]>;
  unresolvedReferenceVariablesByFilterId?: ReadonlyMap<string, string[]>;
  values: Pick<
    DashboardFilterValuesResult,
    'data' | 'erroredFilterIds' | 'filterErrorMessages'
  >;
}): ReadonlyMap<string, AllOptionsOutcome> {
  const outcomes = new Map<string, AllOptionsOutcome>();

  const outcomeOf = (
    name: string,
    filter: SqlQueryDashboardFilter,
  ): AllOptionsOutcome => {
    const known = outcomes.get(name);
    if (known) return known;
    const outcome = getOutcome(name, filter);
    outcomes.set(name, outcome);
    return outcome;
  };

  const getOutcome = (
    name: string,
    filter: SqlQueryDashboardFilter,
  ): AllOptionsOutcome => {
    const loading = unavailable(
      true,
      `Loading the options for ${filter.name}…`,
    );
    const loopError = loopErrors.get(filter.id);
    if (loopError) return unavailable(false, loopError);
    const unresolved = unresolvedReferenceVariablesByFilterId?.get(filter.id);
    if (unresolved) {
      const names = unresolved.map(variable => `$${variable}`).join(', ');
      return unavailable(
        false,
        `Select a value for ${names} to load the options for ${filter.name}.`,
      );
    }

    // Filters in or after a loop stopped above, so this ends.
    const dependencies = (dependenciesByName.get(name) ?? []).flatMap(
      dependency => {
        const dependencyFilter = allFilters.get(dependency);
        return dependencyFilter
          ? [{ name: dependency, ...outcomeOf(dependency, dependencyFilter) }]
          : [];
      },
    );
    const blocked = pickUnavailable(
      dependencies.flatMap(dependency =>
        'unavailable' in dependency ? dependency.unavailable : [],
      ),
    );
    if (blocked) return blocked.isLoading ? loading : { unavailable: blocked };
    // Not run yet, or run with options a dependency no longer has
    const isCurrent = dependencies.every(
      dependency =>
        'options' in dependency &&
        sameValues(dependency.options, loadedOptions.get(dependency.name)),
    );
    if (!isCurrent) return loading;

    if (erroredFilterIds.has(filter.id)) {
      const error = filterErrorMessages.get(filter.id);
      return unavailable(
        false,
        `Couldn't load the options for ${filter.name}${error ? `: ${error}` : '.'}`,
      );
    }
    const result = data.get(filter.id);
    if (!result || result.isLoading) return loading;
    if (result.values.length > ALL_SELECTION_MAX_OPTIONS) {
      return unavailable(false, tooManyOptionsForAllMessage(filter.name));
    }
    if (result.values.length === 0) {
      return unavailable(
        false,
        noOptionsForAllMessage(filter.name, !!result.isCutOff),
      );
    }
    return { options: result.values, isCutOff: !!result.isCutOff };
  };

  for (const [name, filter] of allFilters) outcomeOf(name, filter);
  return outcomes;
}

/** What tiles and the filter bar need to know about the outcomes. */
export function summarizeAllOptionsOutcomes({
  filters,
  allFilters,
  allSelectedNames,
  dependenciesByName,
  loopErrors,
  outcomes,
}: {
  filters: DashboardFilter[];
  allFilters: ReadonlyMap<string, SqlQueryDashboardFilter>;
  allSelectedNames: ReadonlySet<string>;
  dependenciesByName: ReadonlyMap<string, string[]>;
  loopErrors: ReadonlyMap<string, string>;
  outcomes: ReadonlyMap<string, AllOptionsOutcome>;
}) {
  const unavailableVariables = new Map<string, UnavailableVariable>();
  const variableWarnings = new Map<string, string>();
  for (const [name, filter] of allFilters) {
    const outcome = outcomes.get(name);
    if (outcome && 'unavailable' in outcome) {
      unavailableVariables.set(name, outcome.unavailable);
    } else if (outcome?.isCutOff) {
      variableWarnings.set(name, cutOffOptionsForAllMessage(filter.name));
    }
  }
  // Filters in a loop are disabled whatever their selection
  for (const filter of filters) {
    if (!isFilterReferenceableVariable(filter)) continue;
    const name = getFilterVariableName(filter);
    const loopError = loopErrors.get(filter.id);
    if (name && loopError && !unavailableVariables.has(name)) {
      unavailableVariables.set(name, { isLoading: false, message: loopError });
    }
  }

  // Dropdown queries wait on the "All" variables they depend on, too
  const unavailableByFilterId = new Map<string, UnavailableVariable>();
  for (const filter of filters) {
    const name = getFilterVariableName(filter) ?? '';
    const values = getFilterValuesTemplate(filter);
    let dependencies: string[] = [];
    if (allFilters.get(name)?.id === filter.id) {
      dependencies = dependenciesByName.get(name) ?? [];
    } else if (values) {
      dependencies = getAllSelectionDependencies(
        values.template,
        allFilters.keys(),
        values.language,
        allSelectedNames,
      );
    }
    const loopError = loopErrors.get(filter.id);
    const blocked = loopError
      ? { isLoading: false, message: loopError }
      : pickUnavailable(
          dependencies.flatMap(
            dependency => unavailableVariables.get(dependency) ?? [],
          ),
        );
    if (blocked) unavailableByFilterId.set(filter.id, blocked);
  }

  return { unavailableVariables, unavailableByFilterId, variableWarnings };
}
