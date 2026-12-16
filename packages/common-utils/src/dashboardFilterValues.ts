import {
  doesFilterApplyToSource,
  FilterState,
  filtersToQuery,
  filterSupportsAllValue,
  getDashboardVariableFilters,
  getFilterExpression,
  getFilterVariableName,
  isAdhocFilter,
  isAdhocFilterValue,
  isFilterGlobalRequirement,
  isFilterRequired,
  isFilterVariableEnabled,
  parseQuery,
} from '@/filters';
import { isPromqlSavedChartConfig, isRawSqlSavedChartConfig } from '@/guards';
import { hasMacro, isMissingFiltersMacro } from '@/macros';
import { getReferenceVariableFilters } from '@/referenceVariables';
import {
  AdhocDashboardFilter,
  AdhocFilterValue,
  ChartConfigWithOptDateRange,
  DashboardFilter,
  DashboardFilterValue,
  Filter,
  SavedChartConfig,
  VariableFilterValue,
} from '@/types';
import { isFilterSingleSelect } from '@/variables';
import {
  ALL_SELECTION,
  selectionHasValue,
  VariableSelection,
} from '@/variableSelection';

/**
 * A dashboards filter/variable state is persisted as an array of entries in one of two
 * addressing schemes:
 *
 *  - legacy, keyed by SQL expression: `{ type: 'sql', condition: "E IN ('a')" }`
 *  - variable-keyed:                  `{ type: 'variable', name: 'svc', values: ['a'] }`
 *                                     `{ type: 'adhoc', name: 'conds', conditions: [...] }`
 *
 * Expression keying cannot represent two filters that share an `expression`,
 * and has nowhere to put a selection for a filter with no expression at all.
 * Variable keying fixes both, but only exists for variable-enabled filters, so
 * both schemes are accepted when reading state, and state is written in
 * variable-keyed format when possible, falling back to expression-keyed
 * format for filters that are not variable-enabled.
 */

/** One filter's selection: what a `FilterState` holds per key. */
export type FilterSelection = FilterState[string];

/** A variable-keyed entry, without the name it is keyed by. */
export type VariableEntryValue =
  | Omit<VariableFilterValue, 'name'>
  | Omit<AdhocFilterValue, 'name'>;

export type ParsedDashboardFilterValues = {
  /** Selections addressed by SQL expression, parsed via `parseQuery`. */
  byExpression: FilterState;
  /** Selected values and ad hoc conditions addressed by dashboard variable name. */
  byVariable: Map<string, VariableEntryValue>;
  /**
   * Non-`sql` entries (`lucene`, `sql_ast`), carried verbatim so a write doesn't
   * destroy them.
   */
  passthrough: DashboardFilterValue[];
};

const isVariableEntry = (
  entry: DashboardFilterValue,
): entry is VariableFilterValue => entry.type === 'variable';

/** Split a raw entry array into the two addressing schemes + passthrough. */
export function parseDashboardFilterValues(
  entries: DashboardFilterValue[] | undefined,
): ParsedDashboardFilterValues {
  const byVariable = new Map<string, VariableEntryValue>();
  const passthrough: DashboardFilterValue[] = [];
  const sqlEntries: Filter[] = [];

  for (const entry of entries ?? []) {
    if (isVariableEntry(entry) || isAdhocFilterValue(entry)) {
      // There shouldn't be duplicate names, but if there are the first wins.
      if (!byVariable.has(entry.name)) {
        const { name, ...value } = entry;
        byVariable.set(name, value);
      }
      continue;
    }

    if (entry.type !== 'sql') {
      passthrough.push(entry);
      continue;
    }

    // `parseQuery` is lenient: it extracts the clauses it recognizes and drops
    // the rest, so an entry it understands nothing of contributes no key here.
    sqlEntries.push(entry);
  }

  return {
    // Parsed as one batch rather than merged per entry, so multiple entries on
    // one expression combine exactly as they do today.
    byExpression: parseQuery(sqlEntries).filters,
    byVariable,
    passthrough,
  };
}

/**
 * Inverse of `parseDashboardFilterValues`.
 *
 * Ordering is legacy entries, then variable entries, then passthrough — output
 * is deterministic to avoid unnecessary churn in URL query params.
 */
export function serializeDashboardFilterValues(input: {
  byExpression?: FilterState;
  byVariable?: ReadonlyMap<string, VariableEntryValue>;
  passthrough?: DashboardFilterValue[];
}): DashboardFilterValue[] {
  const entries: DashboardFilterValue[] = [
    // Re-use existing filter query rendering for legacy/expression-keyed format
    ...filtersToQuery(input.byExpression ?? {}, { stringifyKeys: false }),
  ];

  for (const [name, value] of input.byVariable ?? []) {
    if (value.type === 'variable' && value.all) {
      // "all" carries no values but is still a selection, so it isn't omitted.
      entries.push({ type: 'variable', name, values: [], all: true });
      continue;
    }
    // Empty selections are omitted.
    const isEmpty =
      value.type === 'adhoc'
        ? value.conditions.length === 0
        : value.values.length === 0;
    if (!isEmpty) entries.push({ name, ...value });
  }

  entries.push(...(input.passthrough ?? []));

  return entries;
}

/**
 * The identity a filter's selection is stored under: its variable name when it
 * has one, otherwise its SQL expression.
 */
export function filterSelectionKey(
  filter: DashboardFilter,
):
  | { kind: 'variable'; name: string }
  | { kind: 'expression'; expression: string } {
  const expression = getFilterExpression(filter);

  if (expression == null) {
    return { kind: 'variable', name: getFilterVariableName(filter) ?? '' };
  }

  if (isFilterVariableEnabled(filter)) {
    const name = getFilterVariableName(filter);
    if (name) return { kind: 'variable', name };
  }

  return { kind: 'expression', expression };
}

/**
 * Resolve one filter's selection out of a parsed entry array.
 *
 * A variable-keyed entry wins over an expression-keyed entry if they address
 * the same filter, including when it holds no values.
 */
export function resolveFilterSelection(
  filter: DashboardFilter,
  parsed: Pick<ParsedDashboardFilterValues, 'byExpression'> & {
    byVariable: ReadonlyMap<string, VariableEntryValue>;
  },
): FilterSelection | undefined {
  const selection = resolveUncappedFilterSelection(filter, parsed);
  if (!selection || !isFilterSingleSelect(filter)) return selection;
  if (selection.included.size <= 1) return selection;

  // State written before the filter became single-select (or by hand) can hold
  // several values; only the first is honored.
  const [first] = selection.included;
  return { ...selection, included: new Set([first]) };
}

function resolveUncappedFilterSelection(
  filter: DashboardFilter,
  parsed: Pick<ParsedDashboardFilterValues, 'byExpression'> & {
    byVariable: ReadonlyMap<string, VariableEntryValue>;
  },
): FilterSelection | undefined {
  const key = filterSelectionKey(filter);
  if (key.kind === 'variable') {
    const values = parsed.byVariable.get(key.name);
    if (values?.type === 'variable') {
      return {
        included: new Set<string | boolean>(values.all ? [] : values.values),
        excluded: new Set(),
      };
    }
  }
  const expression = getFilterExpression(filter);
  if (expression == null) return undefined;
  return new Map(Object.entries(parsed.byExpression)).get(expression);
}

/**
 * The selection of a filter that can hold "all" (`filterSupportsAllValue`), or
 * undefined for any other filter or when nothing is stored for it. Use this
 * rather than `resolveFilterSelection` for such filters, since that can't
 * represent "all".
 */
export function resolveVariableSelection(
  filter: DashboardFilter,
  parsed: { byVariable: ReadonlyMap<string, VariableEntryValue> },
): VariableSelection | undefined {
  if (!filterSupportsAllValue(filter)) return undefined;
  const name = getFilterVariableName(filter);
  const entry = name ? parsed.byVariable.get(name) : undefined;
  if (entry?.type !== 'variable') return undefined;
  return entry.all ? ALL_SELECTION : entry.values;
}

/**
 * Drops `all: true` saved values whose filter no longer offers "All", e.g. after
 * `allowAll` is turned off or the filter is made single-select. The dashboard
 * ignores such values when it loads, so a stale one shouldn't block saving it.
 * Values for undeclared names are kept, as `validateDashboardSavedFilterValues`
 * keeps them.
 */
export function dropUnsupportedAllValues<T extends DashboardFilterValue>(
  filters: DashboardFilter[],
  savedFilterValues: T[],
): T[] {
  const declaredNames = new Set<string>();
  const allCapableNames = new Set<string>();
  for (const filter of filters) {
    const name = getFilterVariableName(filter);
    if (!name) continue;
    declaredNames.add(name);
    if (filterSupportsAllValue(filter)) allCapableNames.add(name);
  }

  return savedFilterValues.filter(
    value =>
      value.type !== 'variable' ||
      !value.all ||
      !declaredNames.has(value.name) ||
      allCapableNames.has(value.name),
  );
}

/** The required filters that have nothing selected, in filter order. */
export function getUnsatisfiedRequiredFilters<
  T extends { id: string; minSelections?: number },
>(
  filters: T[] | undefined,
  selectionByFilterId: ReadonlyMap<string, FilterSelection>,
  /** Selections of filters that can hold "all", which counts as selected. */
  variableSelectionByFilterId?: ReadonlyMap<string, VariableSelection>,
): T[] {
  return (filters ?? []).filter(
    filter =>
      isFilterRequired(filter) &&
      !selectionHasValue(variableSelectionByFilterId?.get(filter.id)) &&
      (selectionByFilterId.get(filter.id)?.included.size ?? 0) === 0,
  );
}

const hasFiltersMacro = (sqlTemplate: string): boolean => {
  try {
    return hasMacro(sqlTemplate, 'filters');
  } catch {
    return false;
  }
};

/** Whether a dashboard's broadcast filters reach a tile with the given config. */
export function configConsumesBroadcastFilters(
  config: SavedChartConfig | ChartConfigWithOptDateRange,
  sourceId: string | undefined,
): boolean {
  if (!('configType' in config)) return true;
  if (config.configType === 'promql') return false;
  if (config.configType === 'sql') {
    return !!sourceId && !isMissingFiltersMacro(config.sqlTemplate);
  }
  return true;
}

/**
 * The ad hoc filters whose conditions reach a tile, i.e. the filters that
 * clicking a value in the tile should update. PromQL tiles take PromQL filters;
 * builder and raw SQL tiles take SQL filters.
 */
export function getAdhocFilterTargetsForTile(
  filters: DashboardFilter[],
  config: SavedChartConfig,
  sourceId: string | undefined,
): AdhocDashboardFilter[] {
  // Ad hoc conditions reach raw SQL only through `$__filters`, which requires a sourceId.
  if (
    isRawSqlSavedChartConfig(config) &&
    !(sourceId && hasFiltersMacro(config.sqlTemplate))
  ) {
    return [];
  }
  const isPromql = isPromqlSavedChartConfig(config);
  return filters
    .filter(isAdhocFilter)
    .filter(
      filter =>
        filter.sourceType === (isPromql ? 'promql' : 'sql') &&
        doesFilterApplyToSource(filter, sourceId),
    );
}

/**
 * The filters that declare a variable named in `names`: value variables, and
 * data source and connection variables, whether a field or text references them.
 */
export function getFiltersDeclaringVariables<T extends DashboardFilter>(
  filters: T[],
  names: Iterable<string>,
): T[] {
  const named = new Set(names);
  const declaring = new Set(
    [
      ...getDashboardVariableFilters(filters),
      ...getReferenceVariableFilters(filters),
    ]
      .filter(({ name }) => named.has(name))
      .map(({ filter }) => filter),
  );
  return filters.filter(filter => declaring.has(filter));
}

/**
 * The subset of `unsatisfiedRequiredFilters` that blocks the given tile.
 *
 * A tile is blocked if any of the following conditions hold:
 * 1. The filter has isGlobalRequirement set.
 * 2. The tile references the filter's variable.
 * 3. The filter applies via broadcast to the tile's source, and the tile
 *    applies broadcast conditions (`consumesBroadcastFilters`).
 * 4. The filter is a data source or connection variable the tile's stored
 *    config references.
 */
export function getBlockingRequiredFilters(
  unsatisfiedRequiredFilters: DashboardFilter[],
  tile: {
    sourceId?: string;
    referencedVariableNames?: readonly string[];
    /** Whether the tile's query applies broadcast filter conditions. */
    consumesBroadcastFilters: boolean;
    /** The reference variables the tile's stored config references. */
    referenceVariableNames?: readonly string[];
  },
): DashboardFilter[] {
  const referencedFilters = new Set(
    getFiltersDeclaringVariables(unsatisfiedRequiredFilters, [
      ...(tile.referencedVariableNames ?? []),
      ...(tile.referenceVariableNames ?? []),
    ]),
  );

  return unsatisfiedRequiredFilters.filter(
    filter =>
      isFilterGlobalRequirement(filter) ||
      referencedFilters.has(filter) ||
      (tile.consumesBroadcastFilters &&
        doesFilterApplyToSource(filter, tile.sourceId)),
  );
}

/** The names of the required filters that block a tile with the given config. */
export function getBlockingRequiredFilterNames({
  config,
  sourceId,
  unsatisfiedRequiredFilters,
  referencedVariables,
  referenceVariableNames,
}: {
  config: SavedChartConfig | ChartConfigWithOptDateRange;
  sourceId: string | undefined;
  unsatisfiedRequiredFilters: DashboardFilter[] | undefined;
  /** The tile's variables, already narrowed to the ones it references. */
  referencedVariables: readonly { name: string }[] | undefined;
  /** The reference variables the tile's stored config references. */
  referenceVariableNames?: readonly string[];
}): string[] {
  return getBlockingRequiredFilters(unsatisfiedRequiredFilters ?? [], {
    sourceId,
    referenceVariableNames,
    referencedVariableNames: referencedVariables?.map(
      variable => variable.name,
    ),
    consumesBroadcastFilters: configConsumesBroadcastFilters(config, sourceId),
  }).map(filter => filter.name);
}
