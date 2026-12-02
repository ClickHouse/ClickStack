import { SQL_QUERY_FILTER_VALUES_SETTINGS } from '@/filters';
import {
  type ChartVariable,
  DASHBOARD_STATIC_FILTER_MAX_OPTIONS,
} from '@/types';

/**
 * A dashboard variable's selection: an explicit list of values, or the
 * `{ all: true }` marker meaning every option its filter offers. Only filters
 * that pass `filterSupportsAllValue` can hold the marker.
 */
export type VariableSelection = string[] | { all: true };

/** The "all" selection. */
export const ALL_SELECTION: VariableSelection = { all: true };

/** True when a selection is the "all" marker. */
export function isAllSelection(
  selection: VariableSelection | undefined,
): selection is { all: true } {
  return (
    selection != null && !Array.isArray(selection) && selection.all === true
  );
}

/**
 * True when a selection is "all" or a non-empty value list. An empty array
 * means nothing is selected, the same as an absent selection.
 */
export function selectionHasValue(
  selection: VariableSelection | undefined,
): selection is VariableSelection {
  return isAllSelection(selection) || (!!selection && selection.length > 0);
}

/**
 * Fill each "all" variable's values with its filter's options, sorted so query
 * keys stay stable. A variable whose options aren't known yet keeps its empty
 * values, so callers can wait for them.
 */
export function expandAllSelections(
  variables: ChartVariable[],
  optionsByVariableName: ReadonlyMap<string, readonly string[]>,
): ChartVariable[] {
  return variables.map(variable => {
    if (!variable.all) return variable;
    const options = optionsByVariableName.get(variable.name);
    return options ? { ...variable, values: [...options].sort() } : variable;
  });
}

/**
 * Most options "All" on a SQL query filter expands to, the same cap as a static
 * list's options. Keeps the expanded `IN (...)` list well within ClickHouse's
 * query size limit.
 */
export const ALL_SELECTION_MAX_OPTIONS = DASHBOARD_STATIC_FILTER_MAX_OPTIONS;

/** Why "All" isn't expanded for a filter with more than the capped options. */
export const tooManyOptionsForAllMessage = (filterName: string) =>
  `"All" on ${filterName} covers more than ` +
  `${ALL_SELECTION_MAX_OPTIONS.toLocaleString('en-US')} options. Add a LIMIT ` +
  `to the filter's query, or narrow it, to use "All".`;

/** Why "All" may be missing options: its options query was cut off. */
export const cutOffOptionsForAllMessage = (filterName: string) =>
  `"All" on ${filterName} may be missing options: its options query stopped ` +
  `after ${SQL_QUERY_FILTER_VALUES_SETTINGS.max_execution_time} s.`;
