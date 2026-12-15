import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import router from 'next/router';
import {
  parseAsBoolean,
  parseAsInteger,
  parseAsString,
  parseAsStringEnum,
  useQueryState,
  useQueryStates,
} from 'nuqs';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  ClickHouseQueryError,
  ColumnMeta,
  filterColumnMetaByType,
  JSDataType,
} from '@hyperdx/common-utils/dist/clickhouse';
import { tcFromSource } from '@hyperdx/common-utils/dist/core/metadata';
import {
  aliasMapToWithClauses,
  isBrowser,
  splitAndTrimWithBracket,
} from '@hyperdx/common-utils/dist/core/utils';
import {
  ConditionFilter,
  Filter,
  isPersistableUserId,
  isTraceSource,
  SourceKind,
  TSource,
} from '@hyperdx/common-utils/dist/types';
import { Box, Flex } from '@mantine/core';
import {
  useDebouncedCallback,
  useDisclosure,
  useDocumentVisibility,
} from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { IconStack2 } from '@tabler/icons-react';
import { useIsFetching } from '@tanstack/react-query';
import { SortingState } from '@tanstack/react-table';

import api, { useCompleteOnboardingTask } from '@/api';
import { usePageTitle } from '@/brand';
import { ActiveFilterPills } from '@/components/ActiveFilterPills';
import { ResponsiveSidePanel } from '@/components/CompactViewport/ResponsiveSidePanel';
import { useCompactViewport } from '@/components/CompactViewport/useCompactViewport';
import { DBSearchPageFilters } from '@/components/DBSearchPageFilters';
import { cleanClickHouseExpression } from '@/components/DBSearchPageFilters/utils';
import { type SeriesGroupFilter } from '@/components/DBTimeChart';
import EmptyState from '@/components/EmptyState';
import { ErrorBoundary } from '@/components/Error/ErrorBoundary';
import OnboardingModal from '@/components/OnboardingModal';
import {
  isPatternFilter,
  parsePatternFilter,
  PatternFilter,
  PatternFilterAction,
  withPatternFilter,
} from '@/components/Patterns/patternFilter';
import { retainGroupByByColumns } from '@/components/SearchGroupBy/searchGroupBy';
import { SearchGroupBySelect } from '@/components/SearchGroupBy/SearchGroupBySelect';
import { getStoredLanguage } from '@/components/SearchInput/SearchWhereInput';
import { SearchClauseEditors } from '@/components/SearchResultsToolbar/SearchClauseEditors';
import { useClauseFieldOptions } from '@/components/SearchResultsToolbar/useClauseFieldOptions';
import { useSearchClauses } from '@/components/SearchResultsToolbar/useSearchClauses';
import { IS_LOCAL_MODE } from '@/config';
import { useAliasMapFromChartConfig } from '@/hooks/useChartConfig';
import { useResolvedSourceParam } from '@/hooks/useResolvedSourceParam';
import { withAppNav } from '@/layout';
import { isNonTrivialSearch } from '@/OnboardingChecklist/onboardingTasks';
import { QueryAttributionProvider } from '@/queryAttribution';
import { useSavedSearch, useUpdateSavedSearch } from '@/savedSearch';
import { useSearchPageFilterState } from '@/searchFilters';
import { useSources } from '@/source';
import { parseRelativeTimeQuery } from '@/timeQuery';
import { TimeZoneOverrideProvider } from '@/timeZoneOverride';
import {
  orderByAfterSelectChange,
  selectItemExpression,
  useLocalStorage,
  usePrevious,
  withMapKeyAlias,
} from '@/utils';

import { getSavedSearchLanding } from './components/SavedSearches/savedSearchTimeRange';
import DirectTraceSidePanel from './components/Search/DirectTraceSidePanel';
import { GeneratedSqlButton } from './components/Search/GeneratedSqlButton';
import { SavedSearchHeader } from './components/Search/SavedSearchHeader';
import { SaveSearchModal } from './components/Search/SaveSearchModal';
import {
  SearchConfigFromSchema,
  SearchConfigSchema,
} from './components/Search/searchConfigSchema';
import { SearchDeltaView } from './components/Search/SearchDeltaView';
import { SearchForm } from './components/Search/SearchForm';
import { SearchNumRows } from './components/Search/SearchNumRows';
import { SearchPatternView } from './components/Search/SearchPatternView';
import { SearchResultsView } from './components/Search/SearchResultsView';
import { TRACE_CHART_MODES } from './components/Search/TraceRedMetricsChart';
import { useDefaultOrderBy } from './components/Search/useDefaultOrderBy';
import { useDirectTraceSearch } from './components/Search/useDirectTraceSearch';
import { useHeatmapLiveTailGuard } from './components/Search/useHeatmapLiveTailGuard';
import { useSearchChartConfigs } from './components/Search/useSearchChartConfigs';
import { useSearchedConfigToChartConfig } from './components/Search/useSearchedConfigToChartConfig';
import { useSearchLiveTail } from './components/Search/useSearchLiveTail';
import { useSearchTelemetry } from './components/Search/useSearchTelemetry';
import { useSearchTimeInput } from './components/Search/useSearchTimeInput';
import { useTraceChartModeReset } from './components/Search/useTraceChartModeReset';
import {
  buildSavedSearchNavigationUrl,
  buildSearchUrl,
  formatDroppedFiltersMessage,
  formatDroppedGroupByMessage,
  getDefaultSourceId,
  QUERY_KEY_PREFIX,
  RED_QUERY_KEY_PREFIX,
  SEARCH_RESULTS_PANEL_KEEP_OPEN_SELECTOR,
} from './components/Search/utils';
import {
  getRelativeTimeOptionLabel,
  LIVE_TAIL_DURATION_MS,
} from './components/TimePicker/utils';
import { useColumns, useResolvedDateTimeColumns } from './hooks/useMetadata';
import { useSqlSuggestions } from './hooks/useSqlSuggestions';
import { useStableCallback } from './hooks/useStableCallback';
import {
  parseAsJsonEncoded,
  parseAsSortingStateString,
  parseAsStringEncoded,
} from './utils/queryParsers';
import { LOCAL_STORE_CONNECTIONS_KEY } from './connection';
import { DBSearchPageAlertModal } from './DBSearchPageAlertModal';
import { SearchConfig } from './types';

import searchPageStyles from '@styles/SearchPage.module.scss';

// Tests and other callers import these from this module.
export {
  buildSavedSearchNavigationUrl,
  GeneratedSqlButton,
  getDefaultSourceId,
  SearchNumRows,
  useDefaultOrderBy,
  useSearchTelemetry,
};

// This is outside as it needs to be a stable reference
const queryStateMap = {
  source: parseAsString,
  where: parseAsStringEncoded,
  select: parseAsStringEncoded,
  whereLanguage: parseAsStringEnum<'sql' | 'lucene'>(['sql', 'lucene']),
  filters: parseAsJsonEncoded<Filter[]>(),
  orderBy: parseAsStringEncoded,
};

/**
 * The saved search being shown, or null for an ad-hoc one.
 *
 * Read from the URL directly because the Next router lags window.location,
 * which races with useQueryStates.
 */
function getSavedSearchIdFromPath(): string | null {
  const paths = window.location.pathname.split('/');
  return paths.length === 3 ? paths[2] : null;
}

/**
 * Tags the page's ClickHouse queries with the saved search they belong to.
 * A wrapper so the page component's own JSX stays where it is.
 */
export function DBSearchPage() {
  return (
    <QueryAttributionProvider
      attribution={{
        surface: 'search',
        search: getSavedSearchIdFromPath() ?? undefined,
      }}
    >
      <TimeZoneOverrideProvider>
        <DBSearchPageContent />
      </TimeZoneOverrideProvider>
    </QueryAttributionProvider>
  );
}

function DBSearchPageContent() {
  // React Compiler would cache the window.location read below as a constant,
  // and the page would not notice a move to or from a saved search.
  'use no memo';

  // Read again here, not passed down: this component re-renders from its own
  // query-state hooks without the wrapper, and must see the current path.
  const savedSearchId = getSavedSearchIdFromPath();

  const [rawSearchedConfig, setSearchedConfig] = useQueryStates(queryStateMap);

  // `?source=` accepts a source name as well as a source ID. Resolve it to an ID
  // here. The param is not changed until the user changes the source in the UI.
  const { source: searchedSource } = useResolvedSourceParam(
    rawSearchedConfig.source,
    {
      kinds: [SourceKind.Log, SourceKind.Trace],
    },
  );

  const searchedConfig = useMemo(
    () => ({ ...rawSearchedConfig, source: searchedSource?.id }),
    [rawSearchedConfig, searchedSource?.id],
  );
  const [directTraceId, setDirectTraceId] = useQueryState(
    'traceId',
    parseAsStringEncoded,
  );

  const { data: savedSearch } = useSavedSearch(
    { id: `${savedSearchId}` },
    {
      enabled: savedSearchId != null,
    },
  );
  const title = usePageTitle(
    savedSearch ? `${savedSearch.name} Search` : 'Search',
  );

  const { data: sources } = useSources();
  const [lastSelectedSourceId, setLastSelectedSourceId] = useLocalStorage(
    'hdx-last-selected-source-id',
    '',
  );
  const directTraceSource =
    directTraceId != null && searchedSource?.kind === SourceKind.Trace
      ? searchedSource
      : undefined;
  const chartSourceId =
    directTraceId != null && !directTraceSource
      ? ''
      : (searchedConfig.source ?? '');

  const [analysisMode, setAnalysisMode] = useQueryState(
    'mode',
    parseAsStringEnum<'results' | 'delta' | 'pattern'>([
      'results',
      'delta',
      'pattern',
    ]).withDefault('results'),
  );

  // RED vs heatmap for the trace results chart. URL state, like the page's
  // other view toggles, so a reload or shared link keeps the view.
  const [traceChartMode, setTraceChartMode] = useQueryState(
    'traceChartMode',
    parseAsStringEnum([...TRACE_CHART_MODES]).withDefault('red'),
  );

  // URL-only, not saved with the search: null uses the source default.
  const [groupByParam, setGroupByParam] = useQueryState(
    'groupBy',
    parseAsStringEncoded,
  );

  const [patternColumn, setPatternColumn] = useQueryState(
    'patternColumn',
    parseAsString,
  );
  const [draftPatternColumn, setDraftPatternColumn] = useState(
    patternColumn ?? '',
  );
  useEffect(() => {
    setDraftPatternColumn(patternColumn ?? '');
  }, [patternColumn]);

  const [isLive, setIsLive] = useQueryState(
    'isLive',
    parseAsBoolean.withDefault(true),
  );
  const [interval, setInterval] = useQueryState(
    'liveInterval',
    parseAsInteger.withDefault(LIVE_TAIL_DURATION_MS),
  );

  useEffect(() => {
    if (analysisMode === 'delta' || analysisMode === 'pattern') {
      setIsLive(false);
    }
  }, [analysisMode, setIsLive]);

  // Event deltas only apply to trace sources that expose a duration. Mirrors
  // the "Event Deltas" tab visibility so the two never disagree.
  const searchedSourceSupportsDelta =
    searchedSource?.kind === SourceKind.Trace &&
    !!searchedSource.durationExpression;

  // Switching to a source that can't do deltas (e.g. a log source) while in
  // delta mode would otherwise leave an empty panel. Fall back to the results
  // table and tell the user why.
  useEffect(() => {
    if (
      analysisMode === 'delta' &&
      searchedSource != null &&
      !searchedSourceSupportsDelta
    ) {
      setAnalysisMode('results');
      notifications.show({
        id: 'delta-mode-unsupported-source',
        color: 'yellow',
        message:
          'Event deltas are only available for trace sources. Switched to the results table.',
      });
    }
  }, [
    analysisMode,
    searchedSource,
    searchedSourceSupportsDelta,
    setAnalysisMode,
  ]);

  const [isFilterSidebarCollapsed, setIsFilterSidebarCollapsed] =
    useLocalStorage<boolean>('isFilterSidebarCollapsed', false);
  // Compact open state stays out of `isFilterSidebarCollapsed`. Writing that
  // key from a phone would collapse the sidebar the next time the same
  // browser opens the page on a desktop.
  const [isCompactFiltersOpen, setIsCompactFiltersOpen] = useState(false);
  const isCompact = useCompactViewport();
  const filtersCollapsed = isCompact
    ? !isCompactFiltersOpen
    : isFilterSidebarCollapsed;
  const collapseFilters = useCallback(() => {
    if (isCompact) {
      setIsCompactFiltersOpen(false);
      return;
    }
    setIsFilterSidebarCollapsed(true);
  }, [isCompact, setIsFilterSidebarCollapsed]);
  const expandFilters = useCallback(() => {
    if (isCompact) {
      setIsCompactFiltersOpen(true);
      return;
    }
    setIsFilterSidebarCollapsed(false);
  }, [isCompact, setIsFilterSidebarCollapsed]);

  const [denoiseResults, _setDenoiseResults] = useQueryState(
    'denoise',
    parseAsBoolean.withDefault(false),
  );
  const setDenoiseResults = useCallback(
    (value: boolean) => {
      setIsLive(false);
      _setDenoiseResults(value);
    },
    [setIsLive, _setDenoiseResults],
  );

  // Get default source
  const defaultSourceId = useMemo(
    () => getDefaultSourceId(sources, lastSelectedSourceId),
    [sources, lastSelectedSourceId],
  );

  const { control, setValue, getValues, reset, handleSubmit, formState } =
    useForm<SearchConfigFromSchema>({
      values: {
        select: searchedConfig.select || '',
        where: searchedConfig.where || '',
        whereLanguage:
          searchedConfig.whereLanguage ?? getStoredLanguage() ?? 'lucene',
        // When source is provided in the URL or in the saved search, don't
        // fallback to the default source.
        source:
          searchedConfig.source ||
          (savedSearchId || directTraceId || rawSearchedConfig.source
            ? ''
            : defaultSourceId),
        filters: searchedConfig.filters ?? [],
        orderBy: searchedConfig.orderBy ?? '',
      },
      resetOptions: {
        keepDirtyValues: true,
        keepErrors: true,
      },
      resolver: zodResolver(SearchConfigSchema),
    });

  const inputSource = useWatch({ name: 'source', control });

  const defaultOrderBy = useDefaultOrderBy(inputSource);

  // The saved search this route loaded, while the source dropdown is still on
  // its source. Its clauses are what an empty SELECT or ORDER BY stands for.
  const activeSavedSearch =
    savedSearchId != null &&
    savedSearch?.id === savedSearchId &&
    savedSearch.source === inputSource
      ? savedSearch
      : undefined;

  // The default search config to use when the user hasn't changed the search config
  const defaultSearchConfig = useMemo(
    () => ({
      select:
        activeSavedSearch?.select ??
        (searchedSource?.kind === SourceKind.Log ||
        searchedSource?.kind === SourceKind.Trace
          ? searchedSource.defaultTableSelectExpression
          : undefined),
      where: activeSavedSearch?.where ?? '',
      whereLanguage: activeSavedSearch?.whereLanguage ?? 'lucene',
      source: activeSavedSearch?.source,
      filters: activeSavedSearch?.filters ?? [],
      orderBy: activeSavedSearch?.orderBy || defaultOrderBy,
    }),
    [searchedSource, activeSavedSearch, defaultOrderBy],
  );

  // const { data: inputSourceObj } = useSource({ id: inputSource });
  const { data: inputSourceObjs } = useSources();
  const inputSourceObj = inputSourceObjs?.find(s => s.id === inputSource);

  const {
    displayedTimeInputValue,
    setDisplayedTimeInputValue,
    setAppliedTimeInput,
    isTimeInputEdited,
    windowPreset,
    setWindowPreset,
    isReady,
    searchedTimeRange,
    onSearch,
    onTimeRangeSelect,
  } = useSearchTimeInput({ isLive });

  // Sync url state back with form state
  // (ex. for history navigation)
  // TODO: Check if there are any bad edge cases here
  const prevSearched = usePrevious(searchedConfig);
  useEffect(() => {
    if (JSON.stringify(prevSearched) !== JSON.stringify(searchedConfig)) {
      reset({
        select: searchedConfig?.select ?? '',
        where: searchedConfig?.where ?? '',
        whereLanguage:
          searchedConfig?.whereLanguage ?? getStoredLanguage() ?? 'lucene',
        source: searchedConfig?.source ?? undefined,
        filters: searchedConfig?.filters ?? [],
        orderBy: searchedConfig?.orderBy ?? '',
      });
    }
  }, [searchedConfig, reset, prevSearched]);

  // Populate searched query with saved search if the query params have
  // been wiped (ex. clicking on the same saved search again)
  useEffect(() => {
    const { source, where, select, whereLanguage, filters } = searchedConfig;
    // Source is "empty" when it's not present in the URL, not when it cannot be resolved
    // to an existing source.
    const isSearchConfigEmpty =
      !rawSearchedConfig.source &&
      !where &&
      !select &&
      !whereLanguage &&
      !filters?.length;

    // Landed on saved search (if we just landed on a searchId route)
    if (
      savedSearch != null && // Make sure saved search data is loaded
      savedSearch.id === savedSearchId && // Make sure we've loaded the correct saved search
      isSearchConfigEmpty // Only populate if URL doesn't have explicit config
    ) {
      const nowMs = performance.timeOrigin + performance.now();
      const landing = getSavedSearchLanding(
        savedSearch.defaultTimeRange,
        window.location.search,
        nowMs,
      );
      // Replace, not push: a pushed entry would leave the bare URL behind,
      // and Back would land on it and re-apply the range forever.
      if (landing?.kind === 'live') {
        // Same writes as picking a live tail range in the time picker.
        const [start, end] = parseRelativeTimeQuery(landing.intervalMs, nowMs);
        setIsLive(true, { history: 'replace' });
        setInterval(landing.intervalMs, { history: 'replace' });
        onTimeRangeSelect(start, end, null, { history: 'replace' });
        const label = getRelativeTimeOptionLabel(landing.intervalMs);
        if (label) setAppliedTimeInput(label);
      } else if (landing?.kind === 'window') {
        const [start, end] = landing.range;
        setWindowPreset({
          durationMs: end.getTime() - start.getTime(),
          endMs: end.getTime(),
        });
        setIsLive(false, { history: 'replace' });
        onTimeRangeSelect(landing.range[0], landing.range[1], undefined, {
          history: 'replace',
        });
      }
      setSearchedConfig({
        source: savedSearch.source,
        where: savedSearch.where,
        select: savedSearch.select,
        whereLanguage: savedSearch.whereLanguage as 'sql' | 'lucene',
        filters: savedSearch.filters ?? [],
        orderBy: savedSearch.orderBy ?? '',
      });
      return;
    }

    if (savedSearchId == null && directTraceId != null && !source) {
      return;
    }

    // Landed on a new search - ensure we have a source selected
    if (savedSearchId == null && defaultSourceId && isSearchConfigEmpty) {
      setSearchedConfig({
        source: defaultSourceId,
        where: '',
        select: '',
        whereLanguage: getStoredLanguage() ?? 'lucene',
        filters: [],
        orderBy: '',
      });
      return;
    }
  }, [
    savedSearch,
    searchedConfig,
    rawSearchedConfig.source,
    setSearchedConfig,
    savedSearchId,
    defaultSourceId,
    directTraceId,
    sources,
    setIsLive,
    setInterval,
    onTimeRangeSelect,
    setAppliedTimeInput,
    setWindowPreset,
  ]);

  const [_queryErrors, setQueryErrors] = useState<{
    [key: string]: Error | ClickHouseQueryError;
  }>({});

  const completeOnboardingTask = useCompleteOnboardingTask();
  const { data: me } = api.useMe();
  // A non-persistable user counts as "already explored" so the POST never fires
  // (see isPersistableUserId).
  const hasExploredData =
    !isPersistableUserId(me?.id) ||
    (me?.onboardingData?.completedTasks.includes('advancedQuery') ?? false);

  useEffect(() => {
    if (!isBrowser || !IS_LOCAL_MODE) return;
    const nullQueryErrors = (event: StorageEvent) => {
      if (event.key === LOCAL_STORE_CONNECTIONS_KEY) {
        setQueryErrors({});
      }
    };

    window.addEventListener('storage', nullQueryErrors);
    return () => {
      window.removeEventListener('storage', nullQueryErrors);
    };
  }, []);

  // recordExploration is false for the programmatic catch-up submit (loading a
  // source / saved search), true for a genuine user search — so only the latter
  // completes "Explore your data". An explicit arg, not a shared ref, so
  // concurrent submits can't consume each other's suppression.
  const onSubmit = useCallback(
    ({
      recordExploration = true,
      resolveTimeRange = true,
    }: { recordExploration?: boolean; resolveTimeRange?: boolean } = {}) => {
      if (resolveTimeRange) {
        onSearch(displayedTimeInputValue);
      }
      handleSubmit(
        ({ select, where, whereLanguage, source, filters, orderBy }) => {
          setSearchedConfig({
            select,
            where,
            whereLanguage,
            source,
            filters,
            orderBy,
          });
          if (
            recordExploration &&
            !IS_LOCAL_MODE &&
            !hasExploredData &&
            isNonTrivialSearch(where, filters)
          ) {
            completeOnboardingTask.mutate('advancedQuery');
          }
        },
      )();
      setPatternColumn(draftPatternColumn || null);
      setQueryErrors({});
    },
    [
      handleSubmit,
      setSearchedConfig,
      displayedTimeInputValue,
      onSearch,
      setQueryErrors,
      draftPatternColumn,
      setPatternColumn,
      completeOnboardingTask,
      hasExploredData,
    ],
  );

  // One debouncer so a catch-up and filter-apply in the same window collapse
  // into one run; useDebouncedCallback keeps the last call's args.
  const debouncedSubmit = useDebouncedCallback(onSubmit, 1000);
  const debouncedCatchUpSubmit = useCallback(
    () => debouncedSubmit({ recordExploration: false }),
    [debouncedSubmit],
  );
  const handleSetFilters = useCallback(
    (filters: Filter[]) => {
      setValue('filters', filters);
      debouncedSubmit();
    },
    [debouncedSubmit, setValue],
  );

  // Top-level column names for the active source, used to quote
  // filter keys that contain special characters.
  const { data: inputSourceColumns } = useColumns(
    {
      databaseName: inputSourceObj?.from?.databaseName ?? '',
      tableName: inputSourceObj?.from?.tableName ?? '',
      connectionId: inputSourceObj?.connection ?? '',
    },
    { enabled: !!inputSourceObj },
  );
  const knownColumns = useMemo(
    () =>
      inputSourceColumns
        ? new Set(inputSourceColumns.map(c => c.name))
        : new Set<string>(),
    [inputSourceColumns],
  );
  // Native JSON columns, so dotted filter keys under them are written as JSON
  // access (`toString(`col`.`a`)`) and not as Map brackets (`col['a']`).
  const jsonColumns = useMemo(
    () =>
      inputSourceColumns
        ? new Set(
            filterColumnMetaByType(inputSourceColumns, [JSDataType.JSON])?.map(
              c => c.name,
            ),
          )
        : new Set<string>(),
    [inputSourceColumns],
  );

  const watchedSource = useWatch({
    control,
    name: 'source',
    // Watch will reset when changing saved search, so we need to default to the URL
    defaultValue: searchedConfig.source ?? undefined,
  });
  const prevSourceRef = useRef(watchedSource);
  // Set when the user switches sources via the dropdown. The follow-up
  // effect waits for the new source's columns to load and then drops any
  // sidebar filters that don't apply to the new schema.
  const pendingFilterReconcileRef = useRef<string | null>(null);
  // Same, for the histogram group by. Also set when a saved search switches the
  // source, since the group by isn't part of the saved search.
  const pendingGroupByReconcileRef = useRef<string | null>(null);
  // Same, for the trace RED/Heatmap choice (see useTraceChartModeReset).
  const { arm: armTraceChartModeReset, disarm: disarmTraceChartModeReset } =
    useTraceChartModeReset({
      searchedSourceId: searchedSource?.id,
      setTraceChartMode,
    });

  const watchedSourceObj = useMemo(
    () => inputSourceObjs?.find(s => s.id === watchedSource),
    [inputSourceObjs, watchedSource],
  );
  const { data: watchedSourceColumns } = useColumns(
    {
      databaseName: watchedSourceObj?.from?.databaseName ?? '',
      tableName: watchedSourceObj?.from?.tableName ?? '',
      connectionId: watchedSourceObj?.connection ?? '',
    },
    { enabled: !!watchedSourceObj },
  );

  const { dateTimeColumns, onResolvedColumnsChange } =
    useResolvedDateTimeColumns(inputSourceColumns);

  const filters = useWatch({ name: 'filters', control });
  const searchFilters = useSearchPageFilterState({
    searchQuery: filters ?? undefined,
    onFilterChange: handleSetFilters,
    dateTimeColumns,
    knownColumns,
    jsonColumns,
    isPreservedFilter: isPatternFilter,
  });

  const patternFilters = useMemo(
    () =>
      (filters ?? []).flatMap(filter => {
        const parsed = parsePatternFilter(filter);
        return parsed ? [parsed] : [];
      }),
    [filters],
  );
  const removePatternFilter = useCallback(
    (removed: PatternFilter) =>
      handleSetFilters(
        (filters ?? []).filter(
          f => f.type !== 'sql' || f.condition !== removed.condition,
        ),
      ),
    [filters, handleSetFilters],
  );
  // Showing matches switches to the results view.
  const addPatternFilter = useCallback(
    (added: ConditionFilter, action: PatternFilterAction) => {
      handleSetFilters(withPatternFilter(filters ?? [], added));
      if (action === 'include') {
        setAnalysisMode('results');
      }
    },
    [filters, handleSetFilters, setAnalysisMode],
  );

  useEffect(() => {
    // If the user changes the source dropdown, reset the select and orderby fields
    // to match the new source selected
    if (watchedSource !== prevSourceRef.current) {
      // Whether the form is only catching up to the source the search config
      // already points at — a source name resolving to its ID, a saved search's
      // own source arriving, or history navigation — rather than the user
      // picking a different source. Either way the URL's other params were
      // chosen deliberately and must not be rewritten.
      const isCatchingUpToConfig =
        !!watchedSource && watchedSource === searchedSource?.id;

      // Re-selecting the searched source undoes a pick whose search hasn't run.
      if (isCatchingUpToConfig) {
        disarmTraceChartModeReset();
      }

      if (isCatchingUpToConfig && savedSearchId == null) {
        prevSourceRef.current = watchedSource;
        if (rawSearchedConfig.source !== watchedSource) {
          // Partial update — the other search params are left as they are.
          setSearchedConfig({ source: watchedSource });
        }
        return;
      }

      prevSourceRef.current = watchedSource;
      const newInputSourceObj = inputSourceObjs?.find(
        s => s.id === watchedSource,
      );
      if (newInputSourceObj != null) {
        // Save the selected source ID to localStorage
        setLastSelectedSourceId(newInputSourceObj.id);

        // Only a real user-initiated source change may reset the query fields. On a saved
        // search route the form also catches up to the source the URL points at
        // (the saved-search effect writes it), and resetting there would discard
        // select/orderBy the link carried — e.g. an unsaved tweak that was
        // bookmarked or refreshed. The submit below still runs, since that is how
        // a freshly loaded page pushes its defaults into the search config.
        if (!isCatchingUpToConfig) {
          pendingGroupByReconcileRef.current = watchedSource ?? null;
          armTraceChartModeReset(watchedSource ?? null);
          // If the user isn't in a saved search (or the source is different from the saved search source), reset fields
          if (savedSearchId == null || savedSearch?.source !== watchedSource) {
            setValue('select', '');
            setValue('orderBy', '');
            // Defer filter clearing: wait until the new source's columns load,
            // then keep filters whose root column exists on the new schema.
            pendingFilterReconcileRef.current = watchedSource ?? null;
            // If the user is in a saved search, prefer the saved search's select/orderBy if available
          } else {
            setValue('select', savedSearch?.select ?? '');
            setValue('orderBy', savedSearch?.orderBy ?? '');
            // Don't clear filters - we're loading from saved search
          }
        }
        // Programmatic catch-up (loading a source / saved search), so use the
        // variant that does NOT credit "Explore your data".
        debouncedCatchUpSubmit();
      }
    }
  }, [
    watchedSource,
    setValue,
    savedSearch,
    savedSearchId,
    inputSourceObjs,
    setLastSelectedSourceId,
    debouncedCatchUpSubmit,
    searchedSource?.id,
    rawSearchedConfig.source,
    setSearchedConfig,
    armTraceChartModeReset,
    disarmTraceChartModeReset,
  ]);

  const retainCompatibleFiltersAndGroupBy = useStableCallback(
    (columns: ColumnMeta[]) => {
      const allowed = new Set(columns.map(c => c.name));

      if (pendingFilterReconcileRef.current === watchedSource) {
        pendingFilterReconcileRef.current = null;
        const dropped = searchFilters.retainFiltersByColumns(allowed);
        if (dropped.length > 0) {
          notifications.show({
            color: 'yellow',
            message: formatDroppedFiltersMessage(dropped.length),
          });
        }
      }

      if (pendingGroupByReconcileRef.current === watchedSource) {
        pendingGroupByReconcileRef.current = null;
        const { kept, dropped } = retainGroupByByColumns(groupByParam, allowed);
        if (dropped.length > 0) {
          setGroupByParam(kept);
          notifications.show({
            color: 'yellow',
            message: formatDroppedGroupByMessage(dropped),
          });
        }
      }
    },
  );

  useEffect(() => {
    if (
      watchedSourceColumns &&
      (pendingFilterReconcileRef.current === watchedSource ||
        pendingGroupByReconcileRef.current === watchedSource)
    ) {
      retainCompatibleFiltersAndGroupBy(watchedSourceColumns);
    }
  }, [watchedSource, watchedSourceColumns, retainCompatibleFiltersAndGroupBy]);

  // openedAtMs is read in the click handler: the modal compares it with the
  // searched window to decide whether that window reads as "the past N".
  const [saveSearchModalState, setSaveSearchModalState] = useState<
    { mode: 'create' | 'update'; openedAtMs: number } | undefined
  >(undefined);
  const openSaveSearchModal = useCallback(
    (mode: 'create' | 'update') =>
      setSaveSearchModalState({
        mode,
        openedAtMs: performance.timeOrigin + performance.now(),
      }),
    [],
  );
  const chartSearchConfig = useMemo(
    () => ({
      select: searchedConfig.select ?? '',
      source: chartSourceId,
      where: searchedConfig.where ?? '',
      whereLanguage:
        searchedConfig.whereLanguage ?? getStoredLanguage() ?? 'lucene',
      filters: searchedConfig.filters ?? [],
      orderBy: searchedConfig.orderBy ?? '',
    }),
    [
      chartSourceId,
      searchedConfig.filters,
      searchedConfig.orderBy,
      searchedConfig.select,
      searchedConfig.where,
      searchedConfig.whereLanguage,
    ],
  );

  const { data: chartConfig, isLoading: isChartConfigLoading } =
    useSearchedConfigToChartConfig(chartSearchConfig, defaultSearchConfig);

  // query error handling
  const { hasQueryError, queryError } = useMemo(() => {
    const hasQueryError = Object.values(_queryErrors).length > 0;
    const queryError: Error | ClickHouseQueryError | null = hasQueryError
      ? Object.values(_queryErrors)[0]
      : null;
    return { hasQueryError, queryError };
  }, [_queryErrors]);
  const inputWhere = useWatch({ name: 'where', control });
  const inputWhereLanguage = useWatch({ name: 'whereLanguage', control });
  // query suggestion for 'where' if error
  const whereSuggestions = useSqlSuggestions({
    input: inputWhere,
    enabled: hasQueryError && inputWhereLanguage === 'sql',
  });

  const queryReady =
    chartConfig?.from?.databaseName &&
    chartConfig?.from?.tableName &&
    chartConfig?.timestampValueExpression;

  const updateSavedSearch = useUpdateSavedSearch();
  const onSaveSearch = useCallback(() => {
    if (savedSearch == null) {
      openSaveSearchModal('create');
    } else {
      handleSubmit(s => {
        updateSavedSearch.mutate(
          {
            id: savedSearch.id,
            ...s,
          },
          {
            onSuccess: () => {
              // Make sure to run the query
              onSubmit();
            },
          },
        );
      })();
    }
  }, [
    savedSearch,
    updateSavedSearch,
    onSubmit,
    handleSubmit,
    openSaveSearchModal,
  ]);

  const isAnyQueryFetching =
    useIsFetching({
      queryKey: [QUERY_KEY_PREFIX],
    }) > 0;

  // Live tail also waits on the RED metric queries. They live under a separate
  // prefix (kept out of the search-latency telemetry above), so without this
  // each ~10s tick would fire a fresh avg/p95/p99 scan without waiting for the
  // previous one, stacking slow quantile queries while live tail runs. Resolves
  // to 0 when the RED tiles aren't mounted, so it's a no-op off the trace view.
  const isRedQueryFetching =
    useIsFetching({
      queryKey: [RED_QUERY_KEY_PREFIX],
    }) > 0;

  const { searchElapsedMs } = useSearchTelemetry({
    isAnyQueryFetching,
    isLive: isLive ?? false,
    sourceId: chartConfig?.source ?? null,
  });

  const isTabVisible = useDocumentVisibility();

  // Row selection is scoped to one result set, so anything that re-queries
  // or changes the result set should reset the selection.
  const selectionResetKey = useMemo(
    () =>
      JSON.stringify([
        searchedConfig,
        searchedTimeRange[0].getTime(),
        searchedTimeRange[1].getTime(),
        denoiseResults,
      ]),
    [searchedConfig, searchedTimeRange, denoiseResults],
  );

  const liveTail = useSearchLiveTail({
    isLive,
    setIsLive,
    interval,
    setInterval,
    isReady,
    searchedSourceId: searchedConfig.source,
    // The save modal captures the search as it stands, so refreshing the time
    // range underneath it is both surprising and a source of query-string
    // writes that would race the navigation to the new saved search. Live tail
    // also waits on the RED metric queries (isRedQueryFetching) so ticks don't
    // stack fresh quantile scans while a previous one is still in flight.
    pause:
      isAnyQueryFetching ||
      isRedQueryFetching ||
      !queryReady ||
      !isTabVisible ||
      saveSearchModalState != null,
    onSearch,
    onTimeRangeSelect,
    setAppliedTimeInput,
    setWindowPreset,
  });

  const dbSqlRowTableConfig = useMemo(() => {
    if (chartConfig == null) {
      return undefined;
    }

    return {
      ...chartConfig,
      dateRange: searchedTimeRange,
    };
  }, [chartConfig, searchedTimeRange]);

  // Stable key for persisting column widths in localStorage. Scoped per saved
  // search when one is loaded, else per source for ad-hoc searches.
  const columnSizeTableId = savedSearchId
    ? `db-search-saved-${savedSearchId}`
    : searchedConfig.source
      ? `db-search-source-${searchedConfig.source}`
      : undefined;

  const displayedColumns = useMemo(() => {
    // `select` is typed as `string | DerivedColumn[]` upstream, but in the
    // search page we always supply a string. Guard for type safety.
    const rawSelect =
      dbSqlRowTableConfig?.select ?? defaultSearchConfig.select ?? '';
    return splitAndTrimWithBracket(
      typeof rawSelect === 'string' ? rawSelect : '',
    );
  }, [dbSqlRowTableConfig?.select, defaultSearchConfig.select]);

  const toggleColumn = useCallback(
    (column: string) => {
      // A column added from the UI can carry an alias, so match the expression too
      const selected = displayedColumns.find(
        s => s === column || selectItemExpression(s) === column,
      );
      const newSelectArray = selected
        ? displayedColumns.filter(s => s !== selected)
        : [
            ...displayedColumns,
            withMapKeyAlias(column, displayedColumns, knownColumns),
          ];
      const nextSelect = newSelectArray.join(', ');
      setValue('select', nextSelect);
      if (selected) {
        const orderBy = getValues('orderBy') ?? '';
        const nextOrderBy = orderByAfterSelectChange({
          prevSelect: displayedColumns.join(', '),
          nextSelect,
          orderBy,
          fallbackOrderBy: defaultSearchConfig.orderBy ?? '',
          sourceOrderBy: defaultOrderBy ?? '',
        });
        if (nextOrderBy !== orderBy) {
          setValue('orderBy', nextOrderBy);
        }
      }
      // Keep the current time range unless the user typed a new one:
      // re-resolving a relative range would refetch the histogram for a
      // column change. Live tail refetches on every tick anyway, so it always
      // re-resolves.
      onSubmit({ resolveTimeRange: !!isLive || isTimeInputEdited });
    },
    [
      displayedColumns,
      knownColumns,
      setValue,
      getValues,
      defaultSearchConfig.orderBy,
      defaultOrderBy,
      onSubmit,
      isLive,
      isTimeInputEdited,
    ],
  );

  const generateSearchUrl = useCallback(
    ({
      where,
      whereLanguage,
      source,
    }: {
      where: SearchConfig['where'];
      whereLanguage: SearchConfig['whereLanguage'];
      source?: TSource;
    }) =>
      buildSearchUrl({
        where,
        whereLanguage,
        source,
        searchedConfig: {
          select: searchedConfig.select,
          where: searchedConfig.where,
          filters: searchedConfig.filters,
        },
        searchedSourceId: searchedSource?.id,
        searchedTimeRange,
        liveInterval: interval,
      }),
    [
      interval,
      searchedConfig.filters,
      searchedConfig.select,
      searchedConfig.where,
      searchedSource?.id,
      searchedTimeRange,
    ],
  );

  const handleTableError = useCallback(
    (error: Error | ClickHouseQueryError) => {
      setIsLive(false);
      setQueryErrors(prev => ({ ...prev, DBSqlRowTable: error }));
    },
    [setIsLive, setQueryErrors],
  );

  const [isAlertModalOpen, { open: openAlertModal, close: closeAlertModal }] =
    useDisclosure();
  const {
    directTraceFocusDate,
    onDirectTraceSourceChange,
    closeDirectTraceSidePanel,
  } = useDirectTraceSearch({
    directTraceId,
    setDirectTraceId,
    directTraceSource,
    sources,
    isReady,
    searchedTimeRange,
    onTimeRangeSelect,
    setIsLive,
    setSearchedConfig,
  });

  useEffect(() => {
    if (isReady && queryReady && !isChartConfigLoading) {
      // Only trigger if we haven't searched yet (no time range in URL)
      const searchParams = new URLSearchParams(window.location.search);
      if (
        directTraceId == null &&
        !searchParams.has('from') &&
        !searchParams.has('to')
      ) {
        onSearch('Live Tail');
      }
    }
  }, [directTraceId, isReady, queryReady, isChartConfigLoading, onSearch]);

  const { data: aliasMap } = useAliasMapFromChartConfig(dbSqlRowTableConfig);

  const aliasWith = useMemo(() => aliasMapToWithClauses(aliasMap), [aliasMap]);

  // The trace results chart shows RED metrics only for a trace source that
  // exposes a duration column; otherwise the single histogram stays. Derived
  // once, as the narrowed source or null, so the callers can't drift apart on
  // which one renders.
  const traceRedMetricsSource =
    searchedSource != null &&
    isTraceSource(searchedSource) &&
    searchedSource.durationExpression
      ? searchedSource
      : null;

  const {
    histogramTimeChartConfig,
    isCustomGroupBy,
    totalCountConfig,
    traceHeatmapChartConfig,
    filtersChartConfig,
  } = useSearchChartConfigs({
    chartConfig,
    searchedSource,
    searchedSelect: searchedConfig.select,
    searchedTimeRange,
    groupByParam,
    aliasWith,
  });

  // The RED/Heatmap area renders only where it fits: not on a compact viewport,
  // and not with a custom group-by, which the RED tiles' fixed grouping can't
  // honor (the histogram can). The chart branch, the switch and the live-tail
  // guard all read this, so they agree on which chart shows.
  const traceChartsSource =
    traceRedMetricsSource != null && !isCompact && !isCustomGroupBy
      ? traceRedMetricsSource
      : null;

  // While the heatmap shows, live tail stays off as in delta and pattern modes:
  // the guard turns it off and the Live option and Resume Live Tail are hidden.
  // Uses the chart branch's conditions, so a stale ?traceChartMode=heatmap or a
  // query error that hides the chart can't take live tail away.
  const isHeatmapChartVisible =
    analysisMode === 'results' &&
    traceChartsSource != null &&
    traceChartMode === 'heatmap' &&
    traceHeatmapChartConfig != null &&
    !hasQueryError;
  useHeatmapLiveTailGuard({ isHeatmapChartVisible, isLive, setIsLive });

  const histogramGroupBySelect = (
    <SearchGroupBySelect
      source={searchedSource}
      value={groupByParam}
      onApply={setGroupByParam}
      dateRange={searchedTimeRange}
    />
  );

  const onSortingChange = useCallback(
    (sortState: SortingState | null) => {
      setIsLive(false);
      const sort = sortState?.at(0);
      setSearchedConfig({
        orderBy: sort
          ? `${sort.id} ${sort.desc ? 'DESC' : 'ASC'}`
          : defaultSearchConfig.orderBy,
      });
    },
    [setIsLive, defaultSearchConfig.orderBy, setSearchedConfig],
  );
  // Parse the orderBy string into a SortingState. We need the string
  // version in other places so we keep this parser separate.
  const initialSortBy = useMemo(() => {
    const orderBy = parseAsSortingStateString.parse(
      searchedConfig.orderBy ?? '',
    );
    return orderBy ? [orderBy] : [];
  }, [searchedConfig.orderBy]);

  // Focus a chart series into the actual search. Applying each group-by value
  // as an "only" filter re-queries both the chart and the results table so
  // they stay in sync (the chart-only visual focus wouldn't touch the table).
  const handleFocusSeries = useCallback(
    (groupFilters: SeriesGroupFilter[]) => {
      // Apply all group filters in one update so a multi-group series focus
      // re-queries once, not once per column. setOnlyFilters keys on the clean
      // (unquoted) column expression; the chart hands us the raw groupBy one.
      searchFilters.setOnlyFilters(
        groupFilters.map(({ column, value }) => ({
          property: cleanClickHouseExpression(column),
          value,
        })),
      );
    },
    [searchFilters],
  );

  const [isDrawerChildModalOpen, setIsDrawerChildModalOpen] = useState(false);

  const rowTableContext = useMemo(
    () => ({
      onPropertyAddClick: searchFilters.setFilterValue,
      displayedColumns,
      toggleColumn,
      generateSearchUrl,
      dbSqlRowTableConfig,
      isChildModalOpen: isDrawerChildModalOpen,
      setChildModalOpen: setIsDrawerChildModalOpen,
      source: searchedSource,
    }),
    [
      searchFilters.setFilterValue,
      searchedSource,
      dbSqlRowTableConfig,
      displayedColumns,
      toggleColumn,
      generateSearchUrl,
      isDrawerChildModalOpen,
    ],
  );

  const inputSourceTableConnection = useMemo(
    () => tcFromSource(inputSourceObj),
    [inputSourceObj],
  );

  const inputSelect = useWatch({ name: 'select', control });
  const inputOrderBy = useWatch({ name: 'orderBy', control });
  const clauseFieldOptions = useClauseFieldOptions({
    tableConnection: inputSourceTableConnection,
    columns: inputSourceColumns,
    dateRange: searchedTimeRange,
    timestampValueExpression: inputSourceObj?.timestampValueExpression,
  });

  const clearSaveSearchModalState = useCallback(
    () => setSaveSearchModalState(undefined),
    [setSaveSearchModalState],
  );

  const onSavedSearchCreated = useCallback(
    async (newSavedSearchId: string) => {
      // nuqs batches query-string writes and flushes them onto whatever path
      // the router reports at flush time, which during a client-side
      // transition is still the old one. Draining the queue first keeps a
      // pending write (live tail refreshes the time range on a timer) from
      // landing after the push and sending us back to /search.
      await setSearchedConfig({});
      router.push(
        buildSavedSearchNavigationUrl(newSavedSearchId, window.location.search),
      );
    },
    [setSearchedConfig],
  );

  const onSourceCreated = useCallback(
    (newSource: TSource) => setValue('source', newSource.id),
    [setValue],
  );

  // The dropdown source can move before the URL source does. An empty SELECT
  // is shown as this default, so it has to follow the dropdown, the same way
  // the sort default follows useDefaultOrderBy(inputSource).
  const sourceDefaultSelect =
    inputSourceObj?.kind === SourceKind.Log ||
    inputSourceObj?.kind === SourceKind.Trace
      ? inputSourceObj.defaultTableSelectExpression
      : undefined;

  const applyClauses = useCallback(
    (change: { select?: string; orderBy: string }) => {
      if (change.select != null) setValue('select', change.select);
      setValue('orderBy', change.orderBy);
      onSubmit();
    },
    [setValue, onSubmit],
  );
  const clauses = useSearchClauses({
    select: inputSelect ?? '',
    orderBy: inputOrderBy ?? '',
    savedSelect: activeSavedSearch?.select,
    savedOrderBy: activeSavedSearch?.orderBy,
    sourceDefaultSelect,
    sourceDefaultOrderBy: defaultOrderBy,
    onChange: applyClauses,
  });

  // SELECT and ORDER BY shape the results table, so they sit on that table
  // and stay hidden on Event Deltas and Event Patterns. Memoized so a where
  // keystroke, which re-renders this page, does not hand the results table a
  // new element and defeat its memo.
  const resultsClauseEditors = useMemo(
    () =>
      analysisMode === 'results' ? (
        <SearchClauseEditors
          clauses={clauses}
          fieldOptions={clauseFieldOptions}
          knownColumns={knownColumns}
          tableConnection={inputSourceTableConnection}
          sourceId={inputSource}
          dateRange={searchedTimeRange}
        />
      ) : null,
    [
      analysisMode,
      clauses,
      clauseFieldOptions,
      knownColumns,
      inputSourceTableConnection,
      inputSource,
      searchedTimeRange,
    ],
  );

  // What the results and pattern views share.
  const chartViewProps = {
    searchedTimeRange,
    histogramTimeChartConfig,
    totalCountConfig,
    isCustomGroupBy,
    sourceId: searchedConfig.source ?? undefined,
    groupBySelect: histogramGroupBySelect,
    isReady,
    isLive,
    isSearching: isAnyQueryFetching,
    searchElapsedMs,
    hasQueryError,
    isCompact,
    filtersCollapsed,
    onExpandFilters: expandFilters,
    onTimeRangeSelect: liveTail.handleTimeRangeSelect,
    onFocusSeries: handleFocusSeries,
  };

  return (
    <Flex
      direction="column"
      h="var(--app-viewport-height)"
      style={{ overflow: 'hidden' }}
      data-testid="search-page"
    >
      <Head>
        <title>{title}</title>
      </Head>
      {!IS_LOCAL_MODE && isAlertModalOpen && (
        <DBSearchPageAlertModal
          id={savedSearch?.id}
          searchedConfig={searchedConfig}
          open={isAlertModalOpen}
          onClose={closeAlertModal}
        />
      )}
      <OnboardingModal />
      {savedSearch && (
        <SavedSearchHeader
          savedSearch={savedSearch}
          searchedConfig={searchedConfig}
          onSaveAsNew={() => openSaveSearchModal('create')}
        />
      )}
      <SearchForm
        control={control}
        isDirty={formState.isDirty}
        onSubmit={onSubmit}
        isCompact={isCompact}
        savedSearchId={savedSearchId}
        sourceId={inputSource}
        source={inputSourceObj}
        tableConnection={inputSourceTableConnection}
        onSourceCreated={onSourceCreated}
        alerts={savedSearch?.alerts}
        onSaveSearch={onSaveSearch}
        onUpdateSearch={() => openSaveSearchModal('update')}
        onOpenAlerts={openAlertModal}
        searchedTimeRange={searchedTimeRange}
        timeInputValue={displayedTimeInputValue}
        setTimeInputValue={setDisplayedTimeInputValue}
        onTimePickerSearch={liveTail.onTimePickerSearch}
        onTimePickerRelativeSearch={liveTail.onTimePickerRelativeSearch}
        showLive={analysisMode === 'results' && !isHeatmapChartVisible}
        isLive={isLive}
        liveInterval={interval}
        refreshFrequency={liveTail.refreshFrequency}
        setRefreshFrequency={liveTail.setRefreshFrequency}
      >
        <ActiveFilterPills
          searchFilters={searchFilters}
          chartConfig={filtersChartConfig}
          dateTimeColumns={dateTimeColumns}
          patternFilters={patternFilters}
          onRemovePatternFilter={removePatternFilter}
          mt={6}
        />
      </SearchForm>
      {searchedConfig != null && searchedSource != null && (
        <SaveSearchModal
          opened={saveSearchModalState != null}
          onClose={clearSaveSearchModalState}
          onCreate={onSavedSearchCreated}
          searchedConfig={searchedConfig}
          isUpdate={saveSearchModalState?.mode === 'update'}
          savedSearchId={savedSearchId}
          isLive={isLive}
          liveIntervalMs={interval}
          searchedTimeRange={searchedTimeRange}
          windowPreset={windowPreset}
          openedAtMs={saveSearchModalState?.openedAtMs ?? null}
        />
      )}
      <DirectTraceSidePanel
        opened={directTraceId != null}
        traceId={directTraceId ?? ''}
        traceSourceId={directTraceSource?.id ?? null}
        dateRange={searchedTimeRange}
        focusDate={directTraceFocusDate}
        onClose={closeDirectTraceSidePanel}
        onSourceChange={onDirectTraceSourceChange}
        keepOpenSelector={SEARCH_RESULTS_PANEL_KEEP_OPEN_SELECTOR}
      />
      <Flex
        direction="column"
        style={{ overflow: 'hidden', flex: 1, minHeight: 0 }}
        className="bg-body"
      >
        {!queryReady ? (
          <Flex direction="column" h="100%">
            {resultsClauseEditors != null && (
              <Box px="sm" pt="sm">
                {resultsClauseEditors}
              </Box>
            )}
            <EmptyState
              h="100%"
              icon={<IconStack2 size={32} />}
              title="No data to display"
              description="Select a source and click the play button to query data."
            />
          </Flex>
        ) : (
          <>
            <ResponsiveSidePanel
              className={searchPageStyles.searchPageContainer}
              opened={!filtersCollapsed}
              onClose={collapseFilters}
              title="Filters"
              panel={
                <ErrorBoundary message="Unable to render search filters">
                  <DBSearchPageFilters
                    denoiseResults={denoiseResults}
                    setDenoiseResults={setDenoiseResults}
                    isLive={isLive}
                    analysisMode={analysisMode}
                    setAnalysisMode={setAnalysisMode}
                    chartConfig={filtersChartConfig}
                    sourceId={inputSourceObj?.id}
                    showDelta={searchedSourceSupportsDelta}
                    onColumnToggle={toggleColumn}
                    displayedColumns={displayedColumns}
                    onCollapse={isCompact ? undefined : collapseFilters}
                    fill={isCompact}
                    {...searchFilters}
                  />
                </ErrorBoundary>
              }
            >
              {analysisMode === 'pattern' && (
                <SearchPatternView
                  {...chartViewProps}
                  chartConfig={chartConfig}
                  source={searchedSource}
                  aliasWith={aliasWith}
                  patternColumn={patternColumn}
                  draftPatternColumn={draftPatternColumn}
                  onDraftPatternColumnChange={setDraftPatternColumn}
                  onSubmit={onSubmit}
                  onPatternFilter={addPatternFilter}
                />
              )}
              {analysisMode === 'delta' &&
                searchedSource != null &&
                isTraceSource(searchedSource) && (
                  <SearchDeltaView
                    chartConfig={chartConfig}
                    searchedTimeRange={searchedTimeRange}
                    aliasWith={aliasWith}
                    source={searchedSource}
                    isReady={isReady}
                    onAddFilter={searchFilters.setFilterValue}
                    filtersCollapsed={filtersCollapsed}
                    onExpandFilters={expandFilters}
                  />
                )}
              {analysisMode === 'results' && (
                <SearchResultsView
                  {...chartViewProps}
                  chartConfig={chartConfig}
                  tableConfig={dbSqlRowTableConfig}
                  clauseEditors={resultsClauseEditors}
                  traceChartsSource={traceChartsSource}
                  traceChartMode={traceChartMode}
                  onTraceChartModeChange={setTraceChartMode}
                  traceHeatmapChartConfig={traceHeatmapChartConfig}
                  isHeatmapChartVisible={isHeatmapChartVisible}
                  shouldShowLiveModeHint={liveTail.shouldShowLiveModeHint}
                  onResumeLiveTail={liveTail.handleResumeLiveTail}
                  queryError={queryError}
                  whereSuggestions={whereSuggestions}
                  onAcceptSuggestion={where => setValue('where', where)}
                  context={rowTableContext}
                  tableId={columnSizeTableId}
                  denoiseResults={denoiseResults}
                  collapseAllRows={liveTail.collapseAllRows}
                  initialSortBy={initialSortBy}
                  selectionResetKey={selectionResetKey}
                  onSortingChange={onSortingChange}
                  onScroll={liveTail.onTableScroll}
                  onError={handleTableError}
                  onSidebarOpen={liveTail.onSidebarOpen}
                  onExpandedRowsChange={liveTail.onExpandedRowsChange}
                  onSelectedRowsChange={liveTail.onSelectedRowsChange}
                  onResolvedColumnsChange={onResolvedColumnsChange}
                />
              )}
            </ResponsiveSidePanel>
          </>
        )}
      </Flex>
    </Flex>
  );
}

const DBSearchPageDynamic = dynamic(async () => DBSearchPage, { ssr: false });

// @ts-expect-error next/dynamic component type does not include the getLayout static
DBSearchPageDynamic.getLayout = withAppNav;

export default DBSearchPageDynamic;
