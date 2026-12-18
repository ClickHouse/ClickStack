import { useMemo, useState } from 'react';
import {
  FilterSelection,
  filterSelectionKey,
} from '@hyperdx/common-utils/dist/dashboardFilterValues';
import {
  filterSupportsAllValue,
  getFilterBroadcastTarget,
  getFilterVariableName,
  getPendingFilterValuesVariables,
  isAdhocFilter,
  isDataSourceFilter,
  isFilterAutoSelectEnabled,
  isFilterGlobalRequirement,
  isFilterReferenceableVariable,
  isFilterRequired,
  isQueryExpressionFilter,
  isReferenceVariableFilter,
  isSqlQueryFilter,
  isStaticListFilter,
  SQL_QUERY_FILTER_VALUES_SETTINGS,
} from '@hyperdx/common-utils/dist/filters';
import { ResolvedOptionRegex } from '@hyperdx/common-utils/dist/referenceVariableRegex';
import { ReferenceVariableValues } from '@hyperdx/common-utils/dist/referenceVariables';
import {
  AdhocFilterCondition,
  BroadcastFilter,
  ChartVariable,
  DashboardFilter,
} from '@hyperdx/common-utils/dist/types';
import { isFilterSingleSelect } from '@hyperdx/common-utils/dist/variables';
import { VariableSelection } from '@hyperdx/common-utils/dist/variableSelection';
import { Group, Stack, Text } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';

import { AdhocDashboardFilter } from './components/AdhocDashboardFilter/AdhocDashboardFilter';
import {
  DashboardFilterLabel,
  FilterCaution,
  FilterEffect,
  getIncompatibleVariablesTooltip,
  getPendingVariablesTooltip,
  getValuesCutOffTooltip,
} from './components/DashboardFilterLabel';
import { FilterLinkToggle } from './components/FilterLinkToggle';
import {
  ConnectionDashboardFilter,
  DataSourceDashboardFilter,
} from './components/ReferenceVariableDashboardFilter';
import { VirtualMultiSelect } from './components/VirtualMultiSelect/VirtualMultiSelect';
import { UnavailableVariable } from './hooks/allOptionsOutcomes';
import { useAutoSelectOnlyOption } from './hooks/useAutoSelectOnlyOption';
import { useDashboardFilterValues } from './hooks/useDashboardFilterValues';

interface DashboardFilterSelectProps {
  filter: DashboardFilter;
  onChange: (selection: VariableSelection) => void;
  /** Concrete selected values. Empty when "All" is selected. */
  value: string[];
  isAllSelected?: boolean;
  values?: string[];
  isLoading?: boolean;
  isError?: boolean;
  /** Shown instead of the generic message when the query's failure is known. */
  errorMessage?: string;
  /**
   * Variables this filter's dropdown query needs a selection for before it can
   * match any rows.
   */
  pendingVariables?: string[];
  /** The values query was cut off at its time limit, so `values` may be incomplete. */
  isValuesCutOff?: boolean;
  /** `values` are a previous query's, shown until the current one answers. */
  isValuesPlaceholder?: boolean;
  /** Whether to select the only offered option by itself. */
  autoSelectOnlyOption?: boolean;
  /** Replaces `getFilterEffect` in the label's help tooltip. */
  effect?: FilterEffect;
  /** Locks the dropdown and explains why in a caution icon. */
  disabledReason?: string;
  /** Set false to withhold "All" from a filter that would otherwise offer it. */
  canSelectAll?: boolean;
  /** Extra caution icons for the label row. */
  cautions?: React.ReactNode;
}

/**
 * Explain a required filter that has nothing selected, naming how far the block
 * it imposes reaches.
 */
export const getRequiredFilterTooltip = (filter: DashboardFilter): string =>
  isFilterGlobalRequirement(filter)
    ? 'Required filter. No tile on this dashboard loads until it has a selection.'
    : 'Required filter. Tiles that use this filter do not load until it has a selection.';

/**
 * Describe what a filter does with the value you pick: broadcast it as a
 * condition, expose it as a variable, both, or neither.
 */
export const getFilterEffect = (filter: DashboardFilter): FilterEffect => {
  const parts: string[] = [];

  const broadcast = getFilterBroadcastTarget(filter);
  if (broadcast) {
    const count = broadcast.appliesToSourceIds?.length ?? 0;
    parts.push(
      count === 0
        ? 'Filters all sources'
        : `Filters ${count} source${count === 1 ? '' : 's'}`,
    );
  }

  const variableName = isFilterReferenceableVariable(filter)
    ? getFilterVariableName(filter)
    : undefined;
  if (variableName) {
    parts.push(
      `${parts.length > 0 ? 'a' : 'A'}vailable as variable ($${variableName})`,
    );
  }

  if (parts.length === 0) {
    return {
      hasEffect: false,
      tooltip:
        'This filter neither broadcasts nor acts as a variable - it has no effect',
    };
  }
  return { hasEffect: true, tooltip: parts.join(', ') };
};

/**
 * The filters that select their only option by themselves. Filters that share
 * a selection are left out: each would overwrite what the other picked.
 */
export const getAutoSelectFilterIds = (
  filters: DashboardFilter[],
): ReadonlySet<string> => {
  const keyOf = (filter: DashboardFilter) =>
    JSON.stringify(filterSelectionKey(filter));
  const keyCounts = new Map<string, number>();
  for (const filter of filters) {
    const key = keyOf(filter);
    keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);
  }
  return new Set(
    filters
      .filter(
        filter =>
          isFilterAutoSelectEnabled(filter) &&
          keyCounts.get(keyOf(filter)) === 1,
      )
      .map(({ id }) => id),
  );
};

export const DashboardFilterSelect = ({
  filter,
  onChange,
  value,
  isAllSelected = false,
  values,
  isLoading,
  isError,
  errorMessage,
  pendingVariables,
  isValuesCutOff,
  isValuesPlaceholder,
  autoSelectOnlyOption,
  effect: effectOverride,
  disabledReason,
  canSelectAll = true,
  cautions,
}: DashboardFilterSelectProps) => {
  const valuesOrEmptyMemo = useMemo(() => values ?? [], [values]);
  const effect = effectOverride ?? getFilterEffect(filter);
  const hasSelection = isAllSelected || value.length > 0;
  const isMissingRequiredValue = isFilterRequired(filter) && !hasSelection;

  // Only a complete, current list can say that an option is the only one
  const isValuesSettled =
    values != null &&
    !isLoading &&
    !isError &&
    !isValuesCutOff &&
    !isValuesPlaceholder &&
    !disabledReason;
  useAutoSelectOnlyOption({
    options:
      autoSelectOnlyOption && isValuesSettled && !isAllSelected
        ? values
        : undefined,
    selected: value,
    onSelect: option => onChange([option]),
  });

  return (
    <Stack gap={2}>
      <DashboardFilterLabel name={filter.name} effect={effect}>
        {disabledReason && (
          <FilterCaution
            label={disabledReason}
            testId={`dashboard-filter-blocked-${filter.name}`}
          />
        )}
        {isMissingRequiredValue && (
          <FilterCaution
            label={getRequiredFilterTooltip(filter)}
            testId={`dashboard-filter-required-${filter.name}`}
          />
        )}
        {!!pendingVariables?.length && (
          <FilterCaution
            label={getPendingVariablesTooltip(pendingVariables)}
            testId={`dashboard-filter-pending-variable-${filter.name}`}
          />
        )}
        {cautions}
        {isValuesCutOff && (
          <FilterCaution
            label={getValuesCutOffTooltip(
              SQL_QUERY_FILTER_VALUES_SETTINGS.max_execution_time,
            )}
            testId={`dashboard-filter-values-cut-off-${filter.name}`}
          />
        )}
        {isError && (
          <FilterCaution
            label={
              errorMessage ??
              "Filter values query failed. The filter's query may be invalid."
            }
            testId={`dashboard-filter-error-${filter.name}`}
            variant="danger"
          />
        )}
      </DashboardFilterLabel>
      <div style={{ width: 250 }}>
        <VirtualMultiSelect
          placeholder={hasSelection ? undefined : filter.name}
          values={value}
          enableAllOption={canSelectAll && filterSupportsAllValue(filter)}
          isAllOptionSelected={isAllSelected}
          data={valuesOrEmptyMemo}
          // Surface loading as a dropdown hint rather than disabling the control,
          // so a completed/empty/failed query stays interactive and the user can
          // still clear or adjust the selection. Only a `disabledReason` locks it.
          loading={isLoading}
          disabled={!!disabledReason}
          // A static list renders in the order its author wrote it, and a SQL
          // query filter in the order its query returns.
          sort={!isStaticListFilter(filter) && !isSqlQueryFilter(filter)}
          isMultiSelect={!isFilterSingleSelect(filter)}
          onChange={onChange}
          data-testid={`dashboard-filter-select-${filter.name}`}
        />
      </div>
    </Stack>
  );
};

/** Stable identity for the unlinked case, so the memo below doesn't re-run. */
const EMPTY_SELECTIONS: ReadonlyMap<string, FilterSelection> = new Map();

interface DashboardFilterProps {
  filters: DashboardFilter[];
  selectionByFilterId: ReadonlyMap<string, FilterSelection>;
  onSetFilterValue: (filterId: string, selection: VariableSelection) => void;
  adhocConditionsByFilterId?: ReadonlyMap<string, AdhocFilterCondition[]>;
  onSetAdhocConditions?: (
    filterId: string,
    conditions: AdhocFilterCondition[],
  ) => void;
  dateRange: [Date, Date];
  /**
   * The dashboard's variables and their current selections, with "All"
   * expanded once its options load. Defined only when filters on this
   * dashboard can be exposed as variables at all, so it doubles as the gate
   * for variable-specific copy.
   */
  variables?: ChartVariable[];
  /** Filters whose dropdown query can't run yet, or at all, by filter ID. */
  unavailableByFilterId?: ReadonlyMap<string, UnavailableVariable>;
  /** Required filters with nothing selected, which can block ad hoc filters. */
  unsatisfiedRequiredFilters?: DashboardFilter[];
  /** The selected ID of each data source and connection variable, by name. */
  referenceVariableValues?: ReferenceVariableValues;
  /** Each data source and connection variable's resolved regex, by filter ID. */
  optionRegexByFilterId?: ReadonlyMap<string, ResolvedOptionRegex>;
  /**
   * The reference variables each filter's fields reference that leave it
   * nothing to query, by filter ID. `filters` are otherwise expected with
   * their references resolved.
   */
  unresolvedReferenceVariablesByFilterId?: ReadonlyMap<string, string[]>;
  /** The subset of those selecting a source the filter can't use. */
  incompatibleReferenceVariablesByFilterId?: ReadonlyMap<string, string[]>;
  /** The filter selections that broadcast to a source, for `$__filters` */
  getDashboardFilters?: (sourceId: string) => BroadcastFilter[];
}

const DashboardFilters = ({
  filters,
  dateRange,
  selectionByFilterId,
  onSetFilterValue,
  adhocConditionsByFilterId,
  onSetAdhocConditions,
  variables,
  unavailableByFilterId,
  unsatisfiedRequiredFilters,
  referenceVariableValues,
  optionRegexByFilterId,
  unresolvedReferenceVariablesByFilterId,
  incompatibleReferenceVariablesByFilterId,
  getDashboardFilters,
}: DashboardFilterProps) => {
  // "Link" mode (opt-in, off by default): each dropdown's values are narrowed by
  // the others' selections. Off by default because contingent value lookups
  // can't use the cheap per-key rollups and are more expensive at scale. When
  // on, all of a source's facets are computed in a single groupUniqArrayIf scan.
  const [linked, setLinked] = useState(false);

  // A filter whose data source variable has no selection has nothing to query
  // yet, and one that needs another filter's "All" options waits for them.
  const queryableFilters = useMemo(
    () =>
      filters.filter(
        filter =>
          !unresolvedReferenceVariablesByFilterId?.has(filter.id) &&
          !unavailableByFilterId?.has(filter.id),
      ),
    [filters, unresolvedReferenceVariablesByFilterId, unavailableByFilterId],
  );

  const {
    data: filterValuesById,
    erroredFilterIds,
    filterErrorMessages,
    isFetching,
  } = useDashboardFilterValues({
    filters: queryableFilters,
    dateRange,
    variables,
    getDashboardFilters,
    // Only narrow by sibling selections when linked.
    selectionByFilterId: linked ? selectionByFilterId : EMPTY_SELECTIONS,
  });

  // "All" is carried on the variable, since the regular selection can't hold it
  const allSelectedVariableNames = useMemo(
    () =>
      new Set(
        variables?.filter(variable => variable.all).map(({ name }) => name),
      ),
    [variables],
  );

  const autoSelectFilterIds = useMemo(
    () => getAutoSelectFilterIds(filters),
    [filters],
  );

  // Linking narrows queried dropdowns by sibling selections; a static
  // list can neither constrain nor be constrained, so it doesn't count.
  const linkableFiltersCount = useMemo(
    () => filters.filter(isQueryExpressionFilter).length,
    [filters],
  );

  return (
    <Group align="start">
      {filters.map(filter => {
        const incompatibleVariables =
          incompatibleReferenceVariablesByFilterId?.get(filter.id) ?? [];
        const unresolvedVariables =
          unresolvedReferenceVariablesByFilterId?.get(filter.id) ?? [];
        // Variables with no selection yet, as opposed to an unusable one
        const unselectedVariables = unresolvedVariables.filter(
          name => !incompatibleVariables.includes(name),
        );
        const unavailable = unavailableByFilterId?.get(filter.id);
        if (isReferenceVariableFilter(filter)) {
          const referenceProps = {
            value: referenceVariableValues?.get(
              getFilterVariableName(filter) ?? '',
            ),
            onChange: (value: string | undefined) =>
              onSetFilterValue(filter.id, value ? [value] : []),
            effect: getFilterEffect(filter),
            requiredTooltip: getRequiredFilterTooltip(filter),
            optionRegex: optionRegexByFilterId?.get(filter.id),
            autoSelectOnlyOption: autoSelectFilterIds.has(filter.id),
          };
          return isDataSourceFilter(filter) ? (
            <DataSourceDashboardFilter
              key={filter.id}
              filter={filter}
              pendingVariables={unresolvedVariables}
              {...referenceProps}
            />
          ) : (
            <ConnectionDashboardFilter
              key={filter.id}
              filter={filter}
              {...referenceProps}
            />
          );
        }
        if (isAdhocFilter(filter)) {
          return (
            <AdhocDashboardFilter
              key={filter.id}
              filter={filter}
              conditions={adhocConditionsByFilterId?.get(filter.id) ?? []}
              onChange={conditions =>
                onSetAdhocConditions?.(filter.id, conditions)
              }
              dateRange={dateRange}
              effect={getFilterEffect(filter)}
              variables={variables}
              unsatisfiedRequiredFilters={unsatisfiedRequiredFilters}
              unresolvedVariables={unresolvedVariables}
              incompatibleVariables={incompatibleVariables}
              unavailable={unavailable}
            />
          );
        }
        const queriedFilterValues = filterValuesById?.get(filter.id);
        const included = selectionByFilterId.get(filter.id)?.included;
        const selectedValues = included
          ? Array.from(included).map(v => v.toString())
          : [];
        // Fall back to the hook-level fetching state only until this filter's
        // query has produced an entry; once it has (even with empty values),
        // honor its own loading flag.
        const isLoadingValues =
          unresolvedVariables.length === 0 &&
          (unavailable?.isLoading ??
            (queriedFilterValues ? queriedFilterValues.isLoading : isFetching));
        const unavailableError =
          unavailable && !unavailable.isLoading
            ? unavailable.message
            : undefined;
        // Only queried and SQL query dropdowns have a values query that can
        // await a variable's selection, besides any data source variable it
        // reads from.
        const pendingVariables = [
          ...unselectedVariables,
          ...(isQueryExpressionFilter(filter)
            ? getPendingFilterValuesVariables(filter, variables)
            : isSqlQueryFilter(filter)
              ? getPendingFilterValuesVariables(
                  { where: filter.sqlTemplate, whereLanguage: 'sql' },
                  variables,
                )
              : []),
        ];
        return (
          <DashboardFilterSelect
            key={filter.id}
            filter={filter}
            isLoading={isLoadingValues}
            isError={
              incompatibleVariables.length > 0 ||
              !!unavailableError ||
              (erroredFilterIds?.has(filter.id) ?? false)
            }
            errorMessage={
              incompatibleVariables.length > 0
                ? getIncompatibleVariablesTooltip(incompatibleVariables)
                : (unavailableError ?? filterErrorMessages?.get(filter.id))
            }
            pendingVariables={pendingVariables}
            isValuesCutOff={queriedFilterValues?.isCutOff}
            isValuesPlaceholder={queriedFilterValues?.isPlaceholder}
            autoSelectOnlyOption={autoSelectFilterIds.has(filter.id)}
            onChange={selection => onSetFilterValue(filter.id, selection)}
            values={queriedFilterValues?.values}
            value={selectedValues}
            isAllSelected={allSelectedVariableNames.has(
              getFilterVariableName(filter) ?? '',
            )}
          />
        );
      })}
      {linkableFiltersCount >= 2 && (
        <Stack gap={2} justify="flex-end">
          {/* Spacer to align the toggle with the inputs (filters have a label row above). */}
          <Text size="xs" c="transparent" aria-hidden>
            &nbsp;
          </Text>
          <FilterLinkToggle
            linked={linked}
            onChange={setLinked}
            showVariableNote={variables !== undefined}
            data-testid="dashboard-filters-link-toggle"
          />
        </Stack>
      )}
      {isFetching && <IconRefresh className="spin-animate" size={12} />}
    </Group>
  );
};

export default DashboardFilters;
