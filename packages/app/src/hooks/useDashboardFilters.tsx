import { useCallback, useMemo } from 'react';
import { partition, uniqBy } from 'lodash';
import { useQueryState } from 'nuqs';
import {
  FilterSelection,
  filterSelectionKey,
  getUnsatisfiedRequiredFilters,
  parseDashboardFilterValues,
  ParsedDashboardFilterValues,
  resolveFilterSelection,
  resolveVariableSelection,
  serializeDashboardFilterValues,
  VariableEntryValue,
} from '@hyperdx/common-utils/dist/dashboardFilterValues';
import {
  AdhocConditionAction,
  AdhocConditionEntry,
  adhocConditionsToFilters,
  adhocConditionsToPromqlFilters,
  doesFilterApplyToSource,
  FilterState,
  filtersToQuery,
  filterSupportsAllValue,
  getDashboardVariableFilters,
  getFilterExpression,
  getFilterVariableName,
  getSqlFilters,
  isAdhocFilter,
  isFilterBroadcastEnabled,
  isQueryExpressionFilter,
  isStaticListFilter,
  mergeAdhocConditions,
} from '@hyperdx/common-utils/dist/filters';
import {
  getOptionRegexPattern,
  isOfferedByOptionRegex,
  ResolvedOptionRegex,
  resolveOptionRegex,
  sortReferenceVariableFilters,
} from '@hyperdx/common-utils/dist/referenceVariableRegex';
import {
  buildReferenceChartVariables,
  getConnectionVariableFilters,
  getReferenceVariableFilters,
  isSourceOfferedByVariable,
  ReferenceVariableSource,
  ReferenceVariableValues,
  resolveFilterReferences,
  resolveVariableReference,
} from '@hyperdx/common-utils/dist/referenceVariables';
import {
  ADHOC_FILTER_MAX_CONDITIONS,
  AdhocDashboardFilter,
  AdhocFilterCondition,
  AdhocFilterConditionSchema,
  AdhocFilterValueSchema,
  BroadcastFilter,
  ChartVariable,
  Connection,
  DashboardFilter,
  TSource,
} from '@hyperdx/common-utils/dist/types';
import {
  expandAllSelections,
  isAllSelection,
  selectionHasValue,
  VariableSelection,
} from '@hyperdx/common-utils/dist/variableSelection';

import {
  notifyAdhocConditionTooLong,
  notifyAdhocFilterFull,
} from '@/components/AdhocDashboardFilter/notifications';
import { dashboardFilterValuesParser } from '@/utils/queryParsers';
import { matchIdOrNameParam } from '@/utils/sourceParams';

const NO_ALL_OPTIONS: ReadonlyMap<string, readonly string[]> = new Map();

const hasSelection = (selection: FilterSelection): boolean =>
  selection.included.size > 0 ||
  selection.excluded.size > 0 ||
  selection.range != null;

/**
 * The variable-keyed format carries a plain list of selected values, so it can
 * only represent an inclusion. An (unsupported) `NOT IN` / `BETWEEN` entry stays
 * expression-keyed.
 */
const isRepresentableAsVariable = (selection: FilterSelection): boolean =>
  selection.excluded.size === 0 && selection.range == null;

const toVariableEntryValue = (
  selection: VariableSelection,
): VariableEntryValue =>
  isAllSelection(selection)
    ? { type: 'variable', values: [], all: true }
    : { type: 'variable', values: selection };

/** Conditions are identified by content (e.g. pill keys), so drop repeats. */
const uniqConditions = (conditions: AdhocFilterCondition[]) =>
  uniqBy(conditions, condition => JSON.stringify(condition));

/**
 * Rebuild the whole state array from the selections every declared filter
 * currently resolves to. Anything that belongs to no declared filter is
 * carried over untouched.
 */
const rebuildEntries = (
  filters: DashboardFilter[],
  parsed: ParsedDashboardFilterValues,
) => {
  const byExpression: FilterState = {};
  const byVariable = new Map<string, VariableEntryValue>();
  const declaredExpressions = new Set<string>();
  const declaredVariableNames = new Set<string>();

  for (const filter of filters) {
    if (isAdhocFilter(filter)) continue;
    const expression = getFilterExpression(filter);
    if (expression) declaredExpressions.add(expression);

    const key = filterSelectionKey(filter);
    if (key.kind !== 'variable') continue;
    declaredVariableNames.add(key.name);
    if (byVariable.has(key.name)) continue; // First definition of a name wins.

    // Read separately because the regular selection can't represent "all"
    if (filterSupportsAllValue(filter)) {
      const selection = resolveVariableSelection(filter, parsed);
      if (selectionHasValue(selection)) {
        byVariable.set(key.name, toVariableEntryValue(selection));
      }
      continue;
    }

    const selection = resolveFilterSelection(filter, parsed);
    if (!selection) continue;
    if (!isRepresentableAsVariable(selection) && expression) {
      byExpression[expression] = selection;
    } else if (selection.included.size > 0) {
      byVariable.set(key.name, {
        type: 'variable',
        values: Array.from(selection.included).map(String),
      });
    }
  }

  // Filters that aren't variable-enabled stay expression-keyed. Written after
  // the loop above so that when a plain and a variable-enabled filter share an
  // expression, the surviving entry carries the plain filter's selection.
  for (const filter of filters) {
    const key = filterSelectionKey(filter);
    if (key.kind !== 'expression') continue;
    const selection = resolveFilterSelection(filter, parsed);
    if (selection && hasSelection(selection)) {
      byExpression[key.expression] = selection;
    }
  }

  // Pass through any entries that don't correspond to a declared filter. Ad hoc
  // filters are skipped above, so their conditions pass through here too.
  for (const [name, value] of parsed.byVariable) {
    if (!declaredVariableNames.has(name)) byVariable.set(name, value);
  }
  for (const [expression, selection] of Object.entries(parsed.byExpression)) {
    if (!declaredExpressions.has(expression)) {
      byExpression[expression] = selection;
    }
  }

  return serializeDashboardFilterValues({
    byExpression,
    byVariable,
    passthrough: parsed.passthrough,
  });
};

const useDashboardFilters = (
  filters: DashboardFilter[],
  {
    sources,
    connections,
    allOptions,
    allFailures,
  }: {
    /**
     * The team's sources. While given, a data source variable's selection
     * may name a source instead of holding its ID, and a selection that the
     * variable no longer offers counts as no selection. Text references to
     * the variable (`$src`, `${src.table}`) read the selected source's tables.
     */
    sources?: readonly (ReferenceVariableSource &
      Pick<TSource, 'kind' | 'connection' | 'disabled'>)[];
    /**
     * The team's connections. While given, a connection variable's selection
     * may name a connection instead of holding its ID.
     */
    connections?: readonly Pick<Connection, 'id' | 'name'>[];
    /**
     * The options loaded "All" selections expand to, by variable name.
     * Data source and connection variable regexes that reference an "All"
     * selection wait for them; static lists expand here regardless.
     */
    allOptions?: ReadonlyMap<string, readonly string[]>;
    /**
     * Why each "All" selection that can't load its options can't, by
     * variable name. A regex reading one offers nothing.
     */
    allFailures?: ReadonlyMap<string, string>;
  } = {},
) => {
  const [filterValueEntries, setFilterValueEntries] = useQueryState(
    'filters',
    dashboardFilterValuesParser,
  );

  const setFilterValue = useCallback(
    (filterId: string, values: VariableSelection) => {
      setFilterValueEntries(prev => {
        const target = filters.find(f => f.id === filterId);
        if (!target) return prev;

        const parsed = parseDashboardFilterValues(prev ?? []);

        // Apply the change to the parsed state rather than to the rebuilt
        // output, so the filter it targets resolves to the new values even when
        // a sibling shares its variable name or expression.
        const key = filterSelectionKey(target);
        if (key.kind === 'variable') {
          // Set even when empty to avoid falling back to a legacy expression-keyed value
          parsed.byVariable.set(key.name, toVariableEntryValue(values));
        } else if (isAllSelection(values) || values.length === 0) {
          delete parsed.byExpression[key.expression];
        } else {
          parsed.byExpression[key.expression] = {
            included: new Set(values),
            excluded: new Set(),
          };
        }

        return rebuildEntries(filters, parsed);
      });
    },
    [setFilterValueEntries, filters],
  );

  /** Replace the conditions of several ad hoc filters in one update. */
  const setAdhocConditionsByFilterId = useCallback(
    (conditionsByFilterId: ReadonlyMap<string, AdhocFilterCondition[]>) => {
      setFilterValueEntries(prev => {
        const parsed = parseDashboardFilterValues(prev ?? []);
        let changed = false;
        for (const [filterId, conditions] of conditionsByFilterId) {
          const target = filters.find(f => f.id === filterId);
          const name = target && getFilterVariableName(target);
          // The URL parser drops an invalid entry whole, losing every condition
          const unique = uniqConditions(conditions);
          const isStorable =
            AdhocFilterValueSchema.shape.conditions.safeParse(unique).success;
          if (!name || !isStorable) continue;
          parsed.byVariable.set(name, { type: 'adhoc', conditions: unique });
          changed = true;
        }
        return changed ? rebuildEntries(filters, parsed) : prev;
      });
    },
    [setFilterValueEntries, filters],
  );

  const setAdhocConditions = useCallback(
    (filterId: string, conditions: AdhocFilterCondition[]) =>
      setAdhocConditionsByFilterId(new Map([[filterId, conditions]])),
    [setAdhocConditionsByFilterId],
  );

  const {
    selectionByFilterId,
    variableSelectionByFilterId,
    adhocConditionsByFilterId,
    ignoredExpressions,
    ignoredVariableNames,
    variables,
    referenceVariableValues,
    optionRegexByFilterId,
  } = useMemo<{
    selectionByFilterId: ReadonlyMap<string, FilterSelection>;
    variableSelectionByFilterId: ReadonlyMap<string, VariableSelection>;
    adhocConditionsByFilterId: ReadonlyMap<string, AdhocFilterCondition[]>;
    ignoredExpressions: string[];
    ignoredVariableNames: string[];
    variables: ChartVariable[];
    referenceVariableValues: ReferenceVariableValues;
    optionRegexByFilterId: ReadonlyMap<string, ResolvedOptionRegex>;
  }>(() => {
    const parsed = parseDashboardFilterValues(filterValueEntries ?? []);
    // Ad hoc filters aren't exposed as variables yet
    const [adhocFilters, nonAdhocFilters] = partition(filters, isAdhocFilter);

    // Keyed by filter ID: two definitions may share one expression
    const selectionByFilterId = new Map<string, FilterSelection>();
    // Filters that can hold "all", in a shape that can represent it
    const variableSelectionByFilterId = new Map<string, VariableSelection>();
    for (const filter of nonAdhocFilters) {
      const selection = resolveFilterSelection(filter, parsed);
      if (selection) selectionByFilterId.set(filter.id, selection);
      const variableSelection = resolveVariableSelection(filter, parsed);
      if (variableSelection) {
        variableSelectionByFilterId.set(filter.id, variableSelection);
      }
    }

    const selectedId = (filterId: string) => {
      const [id] = selectionByFilterId.get(filterId)?.included ?? [];
      return id == null ? undefined : String(id);
    };
    // Hand-written URLs may select by name; from here on selections are IDs.
    const selectId = (filterId: string, id: string) =>
      selectionByFilterId.set(filterId, {
        included: new Set([id]),
        excluded: new Set(),
      });
    if (connections) {
      for (const { filter } of getConnectionVariableFilters(filters)) {
        const value = selectedId(filter.id);
        const matched = value && matchIdOrNameParam(value, connections);
        if (matched) selectId(filter.id, matched.match.id);
      }
    }

    const adhocConditionsByFilterId = new Map<string, AdhocFilterCondition[]>();
    for (const filter of adhocFilters) {
      const value = parsed.byVariable.get(getFilterVariableName(filter) ?? '');
      if (value?.type === 'adhoc') {
        adhocConditionsByFilterId.set(
          filter.id,
          uniqConditions(value.conditions),
        );
      }
    }

    // Find state that doesn't correspond to any declared filter, so the caller can surface a warning.
    const knownExpressions = new Set(
      filters.filter(isQueryExpressionFilter).map(f => f.expression),
    );
    const ignoredExpressions = Object.keys(parsed.byExpression).filter(
      expression => !knownExpressions.has(expression),
    );

    const variableFilters = getDashboardVariableFilters(nonAdhocFilters);
    const referenceVariableFilters = getReferenceVariableFilters(filters);
    const declaredVariableNames = new Set([
      ...variableFilters.map(v => v.name),
      ...referenceVariableFilters.map(v => v.name),
      ...adhocFilters.flatMap(filter => getFilterVariableName(filter) ?? []),
    ]);
    const ignoredVariableNames = Array.from(parsed.byVariable.keys()).filter(
      name => !declaredVariableNames.has(name),
    );

    const declaredVariables: ChartVariable[] = variableFilters.map(
      ({ filter, name }) => {
        const selection = selectionByFilterId.get(filter.id);
        const isAll = isAllSelection(
          variableSelectionByFilterId.get(filter.id),
        );
        return {
          name,
          expression: getFilterExpression(filter),
          // Sorted for deterministic react-query keys. Built explicitly rather
          // than by spreading the definition, so no extra key leaks into them.
          values: selection
            ? Array.from(selection.included).map(String).sort()
            : [],
          maxSelections:
            'maxSelections' in filter ? filter.maxSelections : undefined,
          ...(isAll ? { all: true } : {}),
        };
      },
    );
    // A static list's options are on its definition, so "all" expands here
    const variables = expandAllSelections(
      declaredVariables,
      new Map(
        variableFilters.flatMap(({ filter, name }) =>
          isStaticListFilter(filter) ? [[name, filter.options]] : [],
        ),
      ),
    );

    // Each data source and connection variable after the variables its
    // connection and regex read, so its selection is checked against what it
    // offers given theirs. A selection it doesn't offer counts as none.
    const checkedValues = new Map<string, string | undefined>();
    const optionRegexByFilterId = new Map<string, ResolvedOptionRegex>();
    // "All" not yet expanded is loading, unless it failed to load
    const unavailableAllVariables = new Map(
      variables
        .filter(variable => variable.all && !allOptions?.has(variable.name))
        .map(({ name }) => {
          const message = allFailures?.get(name);
          return [
            name,
            { isLoading: message == null, message: message ?? '' },
          ] as const;
        }),
    );
    for (const { filter, name } of sortReferenceVariableFilters(filters)) {
      const optionRegex = resolveOptionRegex(
        getOptionRegexPattern(filter),
        [
          ...expandAllSelections(variables, allOptions ?? NO_ALL_OPTIONS),
          ...buildReferenceChartVariables(filters, {
            values: checkedValues,
            sources,
            connections,
          }),
        ],
        { unavailableVariables: unavailableAllVariables },
      );
      optionRegexByFilterId.set(filter.id, optionRegex);
      const value = selectedId(filter.id);
      if (value != null && filter.type === 'DATA_SOURCE' && sources) {
        // An unselected connection variable leaves its reference, which no
        // source's connection matches
        const connection =
          resolveVariableReference(filter.connection, checkedValues) ??
          filter.connection;
        // Match names among offered sources only, so a name shared with a
        // source on another connection or of another kind isn't ambiguous
        const offeredSources = sources.filter(
          source =>
            isSourceOfferedByVariable(source, {
              allowedSourceKinds: filter.allowedSourceKinds,
              connection,
            }) && isOfferedByOptionRegex(source.name, optionRegex),
        );
        const matched = matchIdOrNameParam(value, offeredSources);
        if (matched) {
          selectId(filter.id, matched.match.id);
        } else {
          selectionByFilterId.delete(filter.id);
        }
      } else if (value != null && filter.type === 'CONNECTION') {
        // An ID that matches no connection is left for the picker to show as unselected
        const connection = connections?.find(({ id }) => id === value);
        if (
          connection &&
          !isOfferedByOptionRegex(connection.name, optionRegex)
        ) {
          selectionByFilterId.delete(filter.id);
        }
      }
      if (!checkedValues.has(name))
        checkedValues.set(name, selectedId(filter.id));
    }

    const referenceVariableValues = new Map(
      referenceVariableFilters.map(({ filter, name }) => [
        name,
        selectedId(filter.id),
      ]),
    );
    variables.push(
      ...buildReferenceChartVariables(filters, {
        values: referenceVariableValues,
        sources,
        connections,
      }),
    );

    return {
      selectionByFilterId,
      variableSelectionByFilterId,
      adhocConditionsByFilterId,
      variables,
      referenceVariableValues,
      optionRegexByFilterId,
      ignoredExpressions,
      ignoredVariableNames,
    };
  }, [
    filterValueEntries,
    filters,
    sources,
    connections,
    allOptions,
    allFailures,
  ]);

  /**
   * Drop every URL `filters=` entry that corresponds to no declared filter —
   * the expressions in `ignoredFilterExpressions` and the variable names in
   * `ignoredVariableNames`. Declared selections and passthrough entries stay.
   */
  const removeIgnoredFilterState = useCallback(() => {
    if (ignoredExpressions.length === 0 && ignoredVariableNames.length === 0) {
      return;
    }
    setFilterValueEntries(prev => {
      const parsed = parseDashboardFilterValues(prev ?? []);
      for (const expression of ignoredExpressions) {
        delete parsed.byExpression[expression];
      }
      for (const name of ignoredVariableNames) {
        parsed.byVariable.delete(name);
      }
      return serializeDashboardFilterValues({
        byExpression: parsed.byExpression,
        byVariable: parsed.byVariable,
        passthrough: parsed.passthrough,
      });
    });
  }, [setFilterValueEntries, ignoredExpressions, ignoredVariableNames]);

  // Filters as they query: source and connection variable references replaced
  // by the selections. Unselected references, and those selecting a source the
  // field can't use, are left as written.
  const {
    resolvedFilters,
    unresolvedReferenceVariablesByFilterId,
    incompatibleReferenceVariablesByFilterId,
    unsatisfiedRequiredFilters,
  } = useMemo(() => {
    const sourceKindById = new Map(
      sources?.map(source => [source.id, source.kind]),
    );
    const resolved = filters.map(filter =>
      resolveFilterReferences(filter, referenceVariableValues, sourceKindById),
    );
    const byFilterId = (key: 'unresolvedVariables' | 'incompatibleVariables') =>
      new Map(
        resolved
          .filter(result => result[key].length > 0)
          .map(result => [result.filter.id, result[key]]),
      );
    const resolvedFilters = resolved.map(({ filter }) => filter);
    // A selection whose source or connection is still loading, or unknown,
    // expands text references to nothing, so it blocks tiles like no selection.
    const unselectedReferenceNames = new Set(
      variables
        .filter(variable => variable.reference?.hasSelection === false)
        .map(variable => variable.name),
    );
    const unsatisfied = new Set([
      ...getUnsatisfiedRequiredFilters(
        resolvedFilters,
        selectionByFilterId,
        variableSelectionByFilterId,
      ),
      ...getReferenceVariableFilters(resolvedFilters)
        .filter(({ name }) => unselectedReferenceNames.has(name))
        .map(({ filter }) => filter),
    ]);
    return {
      resolvedFilters,
      unresolvedReferenceVariablesByFilterId: byFilterId('unresolvedVariables'),
      incompatibleReferenceVariablesByFilterId: byFilterId(
        'incompatibleVariables',
      ),
      // Resolved, so their source scopes match the resolved tile sources that
      // getBlockingRequiredFilters compares them with
      unsatisfiedRequiredFilters: resolvedFilters.filter(filter =>
        unsatisfied.has(filter),
      ),
    };
  }, [
    filters,
    referenceVariableValues,
    sources,
    selectionByFilterId,
    variables,
    variableSelectionByFilterId,
  ]);

  /** Returns the set of rendered filter conditions corresponding to filters matching the given predicate */
  const getFiltersQueriesFor = useCallback(
    (predicate: (filter: DashboardFilter) => boolean): BroadcastFilter[] => {
      const seen = new Set<string>();
      const queries: BroadcastFilter[] = [];
      const emit = (emitted: BroadcastFilter[]) => {
        for (const query of emitted) {
          // Two definitions resolving to the same selection would otherwise
          // emit an identical condition twice, churning react-query keys.
          const dedupeKey = JSON.stringify(query);
          if (!seen.has(dedupeKey)) {
            seen.add(dedupeKey);
            queries.push(query);
          }
        }
      };

      for (const filter of resolvedFilters) {
        if (!predicate(filter)) continue;
        if (isAdhocFilter(filter)) {
          const conditions = adhocConditionsByFilterId.get(filter.id);
          if (!conditions) continue;
          emit(
            filter.sourceType === 'promql'
              ? adhocConditionsToPromqlFilters(conditions)
              : adhocConditionsToFilters(conditions),
          );
          continue;
        }
        const expression = getFilterExpression(filter);
        if (expression == null) continue;
        const selection = selectionByFilterId.get(filter.id);
        if (!selection) continue;
        // Wrap keys in `toString()` to support JSON/Dynamic-type columns.
        // All keys can be stringified, since filter select values are stringified as well.
        emit(
          filtersToQuery({ [expression]: selection }, { stringifyKeys: true }),
        );
      }
      return queries;
    },
    [resolvedFilters, selectionByFilterId, adhocConditionsByFilterId],
  );

  /**
   * Apply a value clicked in a tile to each of the given ad hoc filters. A
   * filter that would exceed its condition limit is left unchanged.
   */
  const applyAdhocAction = useCallback(
    (
      filterIds: string[],
      entries: AdhocConditionEntry[],
      action: AdhocConditionAction,
    ) => {
      const targets = filters.filter(
        (filter): filter is AdhocDashboardFilter =>
          isAdhocFilter(filter) && filterIds.includes(filter.id),
      );
      const isStorable = entries.every(
        ({ key, value }) =>
          AdhocFilterConditionSchema.safeParse({ key, operator: '=', value })
            .success,
      );
      if (!isStorable) {
        if (targets[0]) notifyAdhocConditionTooLong(targets[0]);
        return;
      }

      const next = new Map<string, AdhocFilterCondition[]>();
      for (const filter of targets) {
        const merged = mergeAdhocConditions(
          adhocConditionsByFilterId.get(filter.id) ?? [],
          entries,
          action,
        );
        if (merged.length > ADHOC_FILTER_MAX_CONDITIONS) {
          notifyAdhocFilterFull(filter);
          continue;
        }
        next.set(filter.id, merged);
      }
      if (next.size > 0) setAdhocConditionsByFilterId(next);
    },
    [filters, adhocConditionsByFilterId, setAdhocConditionsByFilterId],
  );

  // Its consumers apply it as SQL; PromQL conditions reach tiles by source only.
  const broadcastedFilters = useMemo(
    () => getSqlFilters(getFiltersQueriesFor(isFilterBroadcastEnabled)),
    [getFiltersQueriesFor],
  );

  /**
   * Returns the set of rendered filter conditions which should be
   * broadcast to tiles with the given sourceId
   **/
  const getFilterQueriesForSource = useCallback(
    (sourceId: string | undefined): BroadcastFilter[] =>
      getFiltersQueriesFor(definition =>
        doesFilterApplyToSource(definition, sourceId),
      ),
    [getFiltersQueriesFor],
  );

  return {
    /** Each declared filter's current selection, keyed by `filter.id`. */
    selectionByFilterId,
    /**
     * Queries for the broadcasting filters, unscoped by source. Callers with a
     * per-tile source should prefer `getFilterQueriesForSource`.
     */
    broadcastedFilters,
    /** Set the selected values for a filter, by its ID */
    setFilterValue,
    /** The selected ID of each data source and connection variable, by name. */
    referenceVariableValues,
    /**
     * Each data source and connection variable's regex with the other
     * variables' selections substituted, by filter ID.
     */
    optionRegexByFilterId,
    /** The filters with their reference variable references resolved, in filter order. */
    resolvedFilters,
    /**
     * The reference variables each filter's fields reference that leave it
     * nothing to query, by filter ID: unselected, or in
     * `incompatibleReferenceVariablesByFilterId`.
     */
    unresolvedReferenceVariablesByFilterId,
    /** The reference variables selecting a source a filter's field can't use, by filter ID. */
    incompatibleReferenceVariablesByFilterId,
    /** Each ad hoc filter's current conditions, keyed by `filter.id`. */
    adhocConditionsByFilterId,
    /** Replace the conditions of an ad hoc filter, by its ID */
    setAdhocConditions,
    /** Apply a value clicked in a tile to the given ad hoc filters, by ID */
    applyAdhocAction,
    /** Set the raw filter value state */
    setFilterValueEntries,
    /** The raw persisted entries, as they appear in the URL param. */
    filterValueEntries,
    /**
     * Expressions parsed from the URL `filters=` param that don't correspond
     * to any of this dashboard's declared filters — i.e., values that would
     * be silently dropped. Callers can surface a warning.
     */
    ignoredFilterExpressions: ignoredExpressions,
    /**
     * Variable names from the URL `filters=` param that name no declared
     * variable-enabled filter — orphaned by a rename, a deletion, or a filter
     * whose variable was turned off.
     */
    ignoredVariableNames,
    /**
     * Remove every URL `filters=` entry that matches no declared filter (those
     * in `ignoredFilterExpressions` and `ignoredVariableNames`), clearing the
     * stale state that surfaces the warning banner. A no-op when there is none.
     */
    removeIgnoredFilterState,
    /**
     * Returns the subset of filter queries that should apply to a tile whose
     * source is `sourceId`. Filters with no `appliesToSourceIds` apply to all
     * tiles. Filters with `appliesToSourceIds` defined apply only to tiles
     * whose source ID is in the list. Filters with broadcasting disabled
     * apply to no tiles at all. PromQL ad hoc filters yield `promql` label
     * matchers; the rest yield SQL or Lucene conditions.
     */
    getFilterQueriesForSource,
    /** The dashboard's variable-enabled filters and their currently selected values. */
    variables,
    /** Filters marked required that have nothing selected, if any. */
    unsatisfiedRequiredFilters,
  };
};

export default useDashboardFilters;
