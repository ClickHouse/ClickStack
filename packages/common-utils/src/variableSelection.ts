import {
  type DashboardFilterKind,
  filterSupportsAllValue,
  type FilterValuesTemplateSource,
  getFilterValuesTemplate,
  getFilterVariableName,
  isFilterVariableEnabled,
  SQL_QUERY_FILTER_VALUES_SETTINGS,
} from '@/filters';
import {
  type ChartVariable,
  DASHBOARD_STATIC_FILTER_MAX_OPTIONS,
} from '@/types';
import { getReferencedVariableNames } from '@/variables';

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

/** A filter as far as finding loops between dropdown queries goes. */
type LoopFilter = FilterValuesTemplateSource & {
  type: DashboardFilterKind;
  name: string;
  variableName?: string;
  isVariableEnabled?: boolean;
  allowAll?: boolean;
  maxSelections?: number;
};

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

/** Why filters in a loop that includes "All", or that depend on one, can't be used. */
export const allOptionsLoopMessage = (filterNames: string[]) =>
  filterNames.length === 1
    ? `${filterNames[0]}'s options query references its own variable, which "All" doesn't support. Remove that reference.`
    : `${listFormat.format(filterNames)} reference each other in their options queries, which "All" doesn't support. Remove one of the references.`;

/**
 * Filters that can't be used, with why: those whose dropdown queries reference
 * each other in a loop that includes a filter offering "All", and those whose
 * queries depend on such a loop. Each filter in the loop would need the
 * others' options first. Loops without "All" narrow each other as before.
 */
export function getAllOptionsLoopErrors<T extends LoopFilter>(
  filters: T[],
): ReadonlyMap<T, string> {
  const byName = new Map<string, T>();
  for (const filter of filters.filter(isFilterVariableEnabled)) {
    const name = getFilterVariableName(filter);
    if (name) byName.set(name, filter);
  }
  const references = new Map(
    filters.map(filter => {
      const values = getFilterValuesTemplate(filter);
      const names = values
        ? getReferencedVariableNames(values.template, values.language)
        : [];
      return [filter, names.flatMap(name => byName.get(name) ?? [])];
    }),
  );
  const reachable = new Map(
    filters.map(filter => {
      const seen = new Set<T>();
      const visit = (from: T) => {
        for (const next of references.get(from) ?? []) {
          if (seen.has(next)) continue;
          seen.add(next);
          visit(next);
        }
      };
      visit(filter);
      return [filter, seen];
    }),
  );
  const reaches = (from: T, to: T) => !!reachable.get(from)?.has(to);

  const errors = new Map<T, string>();
  const inLoop = new Set<T>();
  for (const filter of filters) {
    if (inLoop.has(filter) || !reaches(filter, filter)) continue;
    const loop = filters.filter(
      other => reaches(filter, other) && reaches(other, filter),
    );
    loop.forEach(member => inLoop.add(member));
    const hasAll = loop.some(
      member => member.type === 'SQL_QUERY' && filterSupportsAllValue(member),
    );
    if (!hasAll) continue;
    const message = allOptionsLoopMessage(loop.map(member => member.name));
    for (const other of filters) {
      if (!errors.has(other) && reaches(other, filter)) {
        errors.set(other, message);
      }
    }
  }
  return errors;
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

/**
 * Why "All" isn't expanded for a filter whose query returned no options. An
 * empty list would otherwise render as no selection, so tiles would run
 * unfiltered.
 */
export const noOptionsForAllMessage = (filterName: string, isCutOff: boolean) =>
  `"All" on ${filterName} has no options: its query ` +
  (isCutOff
    ? `stopped after ${SQL_QUERY_FILTER_VALUES_SETTINGS.max_execution_time} s before returning any.`
    : 'returned no rows.');

/** Why "All" may be missing options: its options query was cut off. */
export const cutOffOptionsForAllMessage = (filterName: string) =>
  `"All" on ${filterName} may be missing options: its options query stopped ` +
  `after ${SQL_QUERY_FILTER_VALUES_SETTINGS.max_execution_time} s.`;
