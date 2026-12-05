import {
  FormEvent,
  FormEventHandler,
  Fragment,
  memo,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import Link from 'next/link';
import router from 'next/router';
import { formatDistanceToNow } from 'date-fns';
import {
  parseAsBoolean,
  parseAsInteger,
  parseAsString,
  parseAsStringEnum,
  useQueryState,
  useQueryStates,
} from 'nuqs';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod/v3';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  ClickHouseQueryError,
  ColumnMeta,
  filterColumnMetaByType,
  JSDataType,
} from '@hyperdx/common-utils/dist/clickhouse';
import { tcFromSource } from '@hyperdx/common-utils/dist/core/metadata';
import { buildSearchChartConfig } from '@hyperdx/common-utils/dist/core/searchChartConfig';
import {
  aliasMapToWithClauses,
  getReferencedWithClauses,
  isBrowser,
  splitAndTrimWithBracket,
} from '@hyperdx/common-utils/dist/core/utils';
import {
  BuilderChartConfigWithDateRange,
  ChartConfigWithDateRange,
  ConditionFilter,
  DisplayType,
  Filter,
  isPersistableUserId,
  isTraceSource,
  SourceKind,
  TSource,
} from '@hyperdx/common-utils/dist/types';
import {
  ActionIcon,
  Anchor,
  Box,
  Breadcrumbs,
  Button,
  Card,
  Code,
  Flex,
  Grid,
  Group,
  Modal,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  useDebouncedCallback,
  useDisclosure,
  useDocumentVisibility,
} from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import {
  IconBolt,
  IconCode,
  IconLayoutSidebarLeftExpand,
  IconPlayerPlay,
  IconPlus,
  IconStack2,
  IconTags,
  IconX,
} from '@tabler/icons-react';
import { keepPreviousData, useIsFetching } from '@tanstack/react-query';
import { SortingState } from '@tanstack/react-table';
import CodeMirror from '@uiw/react-codemirror';

import api, { useCompleteOnboardingTask } from '@/api';
import { usePageTitle } from '@/brand';
import { ActiveFilterPills } from '@/components/ActiveFilterPills';
import { AlertStatusIcon } from '@/components/AlertStatusIcon';
import { ResponsiveSidePanel } from '@/components/CompactViewport/ResponsiveSidePanel';
import { useCompactViewport } from '@/components/CompactViewport/useCompactViewport';
import { ContactSupportText } from '@/components/ContactSupportText';
import { DBSearchPageFilters } from '@/components/DBSearchPageFilters';
import { cleanClickHouseExpression } from '@/components/DBSearchPageFilters/utils';
import { DBTimeChart, type SeriesGroupFilter } from '@/components/DBTimeChart';
import EmptyState from '@/components/EmptyState';
import { ErrorBoundary } from '@/components/Error/ErrorBoundary';
import { FavoriteButton } from '@/components/FavoriteButton';
import ResourceTerraformPopover from '@/components/Iac/ResourceTerraformPopover';
import { InlineNameInput } from '@/components/InlineNameInput/InlineNameInput';
import { InputControlled } from '@/components/InputControlled';
import OnboardingModal from '@/components/OnboardingModal';
import {
  isPatternFilter,
  parsePatternFilter,
  PatternFilter,
  PatternFilterAction,
  withPatternFilter,
} from '@/components/Patterns/patternFilter';
import {
  isCustomSearchGroupBy,
  resolveSearchGroupBy,
  retainGroupByByColumns,
} from '@/components/SearchGroupBy/searchGroupBy';
import { SearchGroupBySelect } from '@/components/SearchGroupBy/SearchGroupBySelect';
import SearchWhereInput, {
  getStoredLanguage,
} from '@/components/SearchInput/SearchWhereInput';
import SearchPageActionBar from '@/components/SearchPageActionBar';
import SearchTotalCountChart from '@/components/SearchTotalCountChart';
import { TableSourceForm } from '@/components/Sources/SourceForm';
import { SourceSelectControlled } from '@/components/SourceSelect';
import { SQLInlineEditorControlled } from '@/components/SQLEditor/SQLInlineEditor';
import { Tags } from '@/components/Tags';
import { TimePicker } from '@/components/TimePicker';
import { IS_LOCAL_MODE } from '@/config';
import { useAliasMapFromChartConfig } from '@/hooks/useChartConfig';
import { useExplainQuery } from '@/hooks/useExplainQuery';
import { useResolvedSourceParam } from '@/hooks/useResolvedSourceParam';
import { withAppNav } from '@/layout';
import { isNonTrivialSearch } from '@/OnboardingChecklist/onboardingTasks';
import { QueryAttributionProvider } from '@/queryAttribution';
import {
  useCreateSavedSearch,
  useDeleteSavedSearch,
  useSavedSearch,
  useUpdateSavedSearch,
} from '@/savedSearch';
import { useSearchPageFilterState } from '@/searchFilters';
import { getEventBody, useSource, useSources } from '@/source';
import {
  parseRelativeTimeQuery,
  useDefaultTimeRange,
  useNewTimeQuery,
} from '@/timeQuery';
import { TimeZoneOverrideProvider } from '@/timeZoneOverride';
import {
  formatDurationMs,
  orderByAfterRemovingSelectItem,
  QUERY_LOCAL_STORAGE,
  selectItemExpression,
  useLocalStorage,
  usePrevious,
  withMapKeyAlias,
} from '@/utils';
import { recordAction } from '@/utils/browserTelemetry';

import ChartSQLPreview, { SQLPreview } from './components/ChartSQLPreview';
import DBSqlRowTableWithSideBar from './components/DBSqlRowTableWithSidebar';
import PatternTable from './components/PatternTable';
import {
  getPresetWindow,
  getSavedSearchLanding,
  WindowPreset,
} from './components/SavedSearches/savedSearchTimeRange';
import {
  SaveTimeRangeField,
  useSaveTimeRangeField,
} from './components/SavedSearches/SaveTimeRangeField';
import { DBSearchHeatmapChart } from './components/Search/DBSearchHeatmapChart';
import DirectTraceSidePanel from './components/Search/DirectTraceSidePanel';
import {
  TRACE_CHART_MODES,
  TraceRedMetricsChart,
} from './components/Search/TraceRedMetricsChart';
import { useHeatmapLiveTailGuard } from './components/Search/useHeatmapLiveTailGuard';
import { useTraceChartModeReset } from './components/Search/useTraceChartModeReset';
import SourceSchemaPreview, {
  isSourceSchemaPreviewEnabled,
} from './components/SourceSchemaPreview';
import {
  getRelativeTimeOptionLabel,
  LIVE_TAIL_DURATION_MS,
} from './components/TimePicker/utils';
import {
  useColumns,
  useResolvedDateTimeColumns,
  useTableMetadata,
} from './hooks/useMetadata';
import { useSqlSuggestions } from './hooks/useSqlSuggestions';
import { useStableCallback } from './hooks/useStableCallback';
import {
  buildDirectTraceWhereClause,
  getDefaultDirectTraceDateRange,
} from './utils/directTrace';
import {
  parseAsJsonEncoded,
  parseAsSortingStateString,
  parseAsStringEncoded,
} from './utils/queryParsers';
import { LOCAL_STORE_CONNECTIONS_KEY } from './connection';
import { DBSearchPageAlertModal } from './DBSearchPageAlertModal';
import { SearchConfig } from './types';
import { FormatTime } from './useFormatTime';

import searchPageStyles from '@styles/SearchPage.module.scss';

const LIVE_TAIL_REFRESH_FREQUENCY_OPTIONS = [
  { value: '1000', label: '1s' },
  { value: '2000', label: '2s' },
  { value: '4000', label: '4s' },
  { value: '10000', label: '10s' },
  { value: '30000', label: '30s' },
];
const DEFAULT_REFRESH_FREQUENCY = 10000;

const ALLOWED_SOURCE_KINDS = [SourceKind.Log, SourceKind.Trace];
const SearchConfigSchema = z.object({
  select: z.string(),
  source: z.string(),
  where: z.string(),
  whereLanguage: z.enum(['sql', 'lucene']),
  orderBy: z.string(),
  limitAfter: z.string(),
  limitUntil: z.string(),
  filters: z.array(
    z.union([
      z.object({
        type: z.literal('sql_ast'),
        operator: z.enum(['=', '<', '>', '>=', '<=', '!=']),
        left: z.string(),
        right: z.string(),
      }),
      z.object({
        type: z.enum(['sql', 'lucene']),
        condition: z.string(),
      }),
    ]),
  ),
});

type SearchConfigFromSchema = z.infer<typeof SearchConfigSchema>;

const QUERY_KEY_PREFIX = 'search';
// The RED tiles are auxiliary viz, not the results query, so they key their
// queries under a separate prefix to stay out of the `search executed`
// telemetry (which matches [QUERY_KEY_PREFIX] only). Otherwise the slow
// avg/p95/p99 duration query would become what the reported search latency
// measures. The live-tail pause, on the other hand, does wait on this prefix
// (see the pause signal below) so live ticks don't stack fresh quantile scans.
const RED_QUERY_KEY_PREFIX = `${QUERY_KEY_PREFIX}-red`;

// Clicks inside the results panel keep the row side panel open (so users can
// scroll the table or select a different row); clicks anywhere else on the page
// dismiss it.
const SEARCH_RESULTS_PANEL_KEEP_OPEN_SELECTOR =
  '[data-testid="search-results-panel"]';

// Helper function to get the default source id
export function getDefaultSourceId(
  sources: Pick<TSource, 'id' | 'kind' | 'disabled'>[] | undefined,
  lastSelectedSourceId: string | undefined,
): string {
  if (!sources || sources.length === 0) return '';

  // Restrict to sources that this page can actually display.
  const searchableSources = sources.filter(
    s => ALLOWED_SOURCE_KINDS.includes(s.kind) && !s.disabled,
  );
  if (searchableSources.length === 0) return '';

  if (
    lastSelectedSourceId &&
    searchableSources.some(s => s.id === lastSelectedSourceId)
  ) {
    return lastSelectedSourceId;
  }

  return searchableSources[0].id;
}

function SourceEditModal({
  opened,
  onClose,
  inputSource,
}: {
  opened: boolean;
  onClose: () => void;
  inputSource: string | undefined;
}) {
  return (
    <Modal size="xl" opened={opened} onClose={onClose} title="Edit Source">
      <TableSourceForm sourceId={inputSource} />
    </Modal>
  );
}

function NewSourceModal({
  opened,
  onClose,
  onCreate,
}: {
  opened: boolean;
  onClose: () => void;
  onCreate: (source: TSource) => void;
}) {
  return (
    <Modal
      size="xl"
      opened={opened}
      onClose={onClose}
      title="Configure New Source"
    >
      <TableSourceForm isNew defaultName="My New Source" onCreate={onCreate} />
    </Modal>
  );
}

function ResumeLiveTailButton({
  handleResumeLiveTail,
}: {
  handleResumeLiveTail: () => void;
}) {
  return (
    <Button
      size="compact-xs"
      variant="secondary"
      onClick={handleResumeLiveTail}
      leftSection={<IconBolt size={14} />}
    >
      Resume live tail
    </Button>
  );
}

function SearchSubmitButton({
  isFormStateDirty,
}: {
  isFormStateDirty: boolean;
}) {
  return (
    <Button
      data-testid="search-submit-button"
      variant={isFormStateDirty ? 'primary' : 'secondary'}
      type="submit"
      leftSection={<IconPlayerPlay size={16} />}
      style={{ flexShrink: 0 }}
      size="xs"
    >
      Run
    </Button>
  );
}

function ExpandFiltersButton({ onExpand }: { onExpand: () => void }) {
  return (
    <Tooltip label="Show filters" position="bottom">
      <ActionIcon
        variant="subtle"
        size="xs"
        onClick={onExpand}
        aria-label="Show filters"
      >
        <IconLayoutSidebarLeftExpand size={14} />
      </ActionIcon>
    </Tooltip>
  );
}

function SearchResultsCountGroup({
  isFilterSidebarCollapsed,
  onExpandFilters,
  totalCountConfig,
  enableParallelQueries,
  groupBy,
  stats,
}: {
  isFilterSidebarCollapsed: boolean;
  onExpandFilters: () => void;
  totalCountConfig: BuilderChartConfigWithDateRange;
  enableParallelQueries?: boolean;
  groupBy?: ReactNode;
  stats?: ReactNode;
}) {
  return (
    <Group gap="sm" align="center">
      {isFilterSidebarCollapsed && (
        <ExpandFiltersButton onExpand={onExpandFilters} />
      )}
      {groupBy}
      <SearchTotalCountChart
        config={totalCountConfig}
        queryKeyPrefix={QUERY_KEY_PREFIX}
        enableParallelQueries={enableParallelQueries}
      />
      {stats}
    </Group>
  );
}

/** Rows scanned and elapsed time, e.g. `2,895 rows scanned · 216 ms`. */
export function SearchNumRows({
  config,
  enabled,
  searchElapsedMs,
  isSearching,
  isLiveTail = false,
}: {
  config: ChartConfigWithDateRange;
  enabled: boolean;
  searchElapsedMs: number | null;
  isSearching: boolean;
  isLiveTail?: boolean;
}) {
  const { data, isLoading, error } = useExplainQuery(config, {
    enabled,
    // Keep the previous row count on screen while a new EXPLAIN runs so the
    // "rows scanned" value doesn't flash a loading state on every live-tail
    // poll (each poll changes the dateRange, and thus the query key).
    placeholderData: keepPreviousData,
  });

  if (!enabled) {
    return null;
  }

  const numRows = data?.[0]?.rows;

  // During live tail we keep showing the last measured elapsed time and never
  // flash the "…" loading state, so the value doesn't flicker between polls.
  const showElapsedLoading = isSearching && !isLiveTail;
  const showElapsed = showElapsedLoading || searchElapsedMs != null;

  const parts: string[] = [];
  if (isLoading) {
    parts.push('… rows scanned');
  } else if (!error && numRows != null) {
    parts.push(`${Number(numRows).toLocaleString()} rows scanned`);
  }
  if (showElapsed) {
    parts.push(showElapsedLoading ? '…ms' : formatDurationMs(searchElapsedMs!));
  }

  if (parts.length === 0) {
    return null;
  }

  return (
    <>
      <Text size="xs" c="dimmed" aria-hidden>
        &middot;
      </Text>
      <Text size="xs" c="dimmed">
        {parts.join(' · ')}
      </Text>
    </>
  );
}

export function GeneratedSqlButton({
  config,
  sqlConfig,
  enabled,
}: {
  config: ChartConfigWithDateRange;
  sqlConfig?: ChartConfigWithDateRange;
  enabled: boolean;
}) {
  const [opened, { open, close }] = useDisclosure(false);

  if (!enabled) {
    return null;
  }

  // The preview is derived purely from config, not the explain query, so it
  // renders unconditionally. Gating it on explain loading/data would make it
  // flicker on every live-tail poll, since each poll changes the dateRange
  // (and thus the explain queryKey).
  return (
    <>
      <Modal
        opened={opened}
        onClose={close}
        title={sqlConfig != null ? 'Generated SQL (timeline)' : 'Generated SQL'}
        size="xl"
      >
        <ChartSQLPreview config={sqlConfig ?? config} enableCopy />
      </Modal>
      <Tooltip label="Show generated SQL" position="top">
        <ActionIcon
          variant="subtle"
          size="sm"
          color="gray"
          onClick={open}
          aria-label="Show generated SQL"
        >
          <IconCode size={16} />
        </ActionIcon>
      </Tooltip>
    </>
  );
}

function SaveSearchModalComponent({
  searchedConfig,
  opened,
  onClose,
  onCreate,
  isUpdate,
  savedSearchId,
  isLive,
  liveIntervalMs,
  searchedTimeRange,
  windowPreset,
  openedAtMs,
}: {
  searchedConfig: SearchConfig;
  opened: boolean;
  onClose: () => void;
  onCreate: (savedSearchId: string) => Promise<void>;
  isUpdate: boolean;
  savedSearchId: string | undefined | null;
  isLive: boolean;
  liveIntervalMs: number;
  searchedTimeRange: [Date, Date];
  windowPreset: WindowPreset | null;
  openedAtMs: number | null;
}) {
  const { data: savedSearch } = useSavedSearch(
    { id: savedSearchId ?? '' },
    {
      enabled: savedSearchId != null,
    },
  );

  const timeRangeOutcome = useSaveTimeRangeField({
    openedAtMs,
    isLive,
    liveIntervalMs,
    searchedTimeRange,
    windowPreset,
    isUpdate,
    stored: savedSearch?.defaultTimeRange,
  });

  const {
    control,
    handleSubmit,
    formState,
    reset: resetForm,
  } = useForm({
    ...(isUpdate
      ? {
          values: {
            name: savedSearch?.name ?? '',
          },
        }
      : {}),
    resetOptions: {
      keepDirtyValues: true,
      keepErrors: true,
    },
  });

  const closeAndReset = () => {
    resetForm();
    onClose();
  };

  const isValidName = (name?: string): boolean =>
    Boolean(name && name.trim().length > 0);
  const [tags, setTags] = useState<string[]>(savedSearch?.tags || []);

  // Update tags when savedSearch changes
  useEffect(() => {
    if (savedSearch?.tags) {
      setTags(savedSearch.tags);
    }
  }, [savedSearch]);
  const createSavedSearch = useCreateSavedSearch();
  const updateSavedSearch = useUpdateSavedSearch();

  const { data: sourceObj } = useSource({
    id: searchedConfig.source,
    kinds: [SourceKind.Log, SourceKind.Trace],
  });
  const effectiveSelect =
    searchedConfig.select || sourceObj?.defaultTableSelectExpression || '';

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    handleSubmit(async ({ name }) => {
      const timeRange = timeRangeOutcome.value;
      const defaultTimeRangeUpdate =
        timeRange === undefined ? {} : { defaultTimeRange: timeRange };
      if (isUpdate) {
        if (savedSearchId == null) {
          throw new Error('savedSearchId is required for update');
        }

        updateSavedSearch.mutate(
          {
            id: savedSearchId,
            name,
            select: effectiveSelect,
            where: searchedConfig.where ?? '',
            whereLanguage:
              searchedConfig.whereLanguage ?? getStoredLanguage() ?? 'lucene',
            source: searchedConfig.source ?? '',
            orderBy: searchedConfig.orderBy ?? '',
            limitAfter: searchedConfig.limitAfter ?? '',
            limitUntil: searchedConfig.limitUntil ?? '',
            filters: searchedConfig.filters ?? [],
            tags: tags,
            ...defaultTimeRangeUpdate,
          },
          {
            onSuccess: () => {
              onClose();
            },
            onError: error => {
              console.error('Error updating saved search:', error);
              notifications.show({
                color: 'red',
                title: 'Error',
                message:
                  'An error occurred while updating your saved search. Please try again.',
              });
            },
          },
        );
      } else {
        try {
          const savedSearch = await createSavedSearch.mutateAsync({
            name,
            select: effectiveSelect,
            where: searchedConfig.where ?? '',
            whereLanguage:
              searchedConfig.whereLanguage ?? getStoredLanguage() ?? 'lucene',
            source: searchedConfig.source ?? '',
            orderBy: searchedConfig.orderBy ?? '',
            limitAfter: searchedConfig.limitAfter ?? '',
            limitUntil: searchedConfig.limitUntil ?? '',
            filters: searchedConfig.filters ?? [],
            tags: tags,
            ...defaultTimeRangeUpdate,
          });

          await onCreate(savedSearch.id);
          onClose();
        } catch (error) {
          console.error('Error creating saved search:', error);
          notifications.show({
            color: 'red',
            title: 'Error',
            message:
              'An error occurred while saving your search. Please try again.',
          });
        }
      }
    })();
  };

  const isPending = createSavedSearch.isPending || updateSavedSearch.isPending;

  const { data: chartConfig } = useSearchedConfigToChartConfig(searchedConfig);

  return (
    <Modal
      data-testid="save-search-modal"
      opened={opened}
      onClose={closeAndReset}
      title="Save Search"
      centered
      size="lg"
    >
      <form data-testid="save-search-form" onSubmit={onSubmit}>
        <Stack>
          {chartConfig != null ? (
            <Card withBorder>
              <Text size="xs" mb="xs">
                SELECT
              </Text>
              <Text mb="sm" size="xs">{`${chartConfig.select}`}</Text>
              <Text size="xs" mb="xs">
                FROM
              </Text>
              <Text mb="sm" size="xs">
                {chartConfig?.from.databaseName}.{chartConfig?.from.tableName}
              </Text>
              <Text size="xs" mb="xs">
                WHERE
              </Text>
              {chartConfig.where ? (
                <Text size="xs">{chartConfig.where}</Text>
              ) : (
                <Text size="xxs" fs="italic">
                  None
                </Text>
              )}
              <Text size="xs" mb="xs" mt="sm">
                ORDER BY
              </Text>
              <Text size="xs">{`${chartConfig.orderBy ?? ''}`}</Text>
              {searchedConfig.filters && searchedConfig.filters.length > 0 && (
                <>
                  <Text size="xs" mb="xs" mt="sm">
                    FILTERS
                  </Text>
                  <Stack gap="xs">
                    {searchedConfig.filters.map((filter, idx) => (
                      <Text key={idx} size="xs" c="dimmed">
                        {filter.type === 'sql_ast'
                          ? `${filter.left} ${filter.operator} ${filter.right}`
                          : filter.condition}
                      </Text>
                    ))}
                  </Stack>
                </>
              )}
            </Card>
          ) : (
            <Text>Loading Chart Config...</Text>
          )}
          <Box>
            <Text size="xs" mb="xs">
              Name
            </Text>
            <InputControlled
              data-testid="save-search-name-input"
              control={control}
              name="name"
              rules={{ required: true, validate: isValidName }}
            />
          </Box>
          <Box mb="sm">
            <Text size="xs" mb="xs">
              Tags
            </Text>
            <Group gap="xs" align="center" mb="xs">
              {tags.map(tag => (
                <Button
                  key={tag}
                  variant="secondary"
                  size="xs"
                  rightSection={
                    <ActionIcon
                      variant="transparent"
                      color="gray"
                      onClick={(e: React.MouseEvent) => {
                        e.stopPropagation();
                        setTags(tags.filter(t => t !== tag));
                      }}
                      size="xs"
                    >
                      <IconX size={14} />
                    </ActionIcon>
                  }
                >
                  {tag.toUpperCase()}
                </Button>
              ))}
              <Tags allowCreate values={tags} onChange={setTags}>
                <Button
                  data-testid="add-tag-button"
                  variant="secondary"
                  size="xs"
                >
                  <IconPlus size={14} className="me-1" />
                  Add Tag
                </Button>
              </Tags>
            </Group>
          </Box>
          <SaveTimeRangeField
            opensWith={timeRangeOutcome.opensWith}
            customRangeIgnored={timeRangeOutcome.customRangeIgnored}
          />
          <Button
            data-testid="save-search-submit-button"
            variant="primary"
            type="submit"
            disabled={!formState.isValid}
            loading={isPending}
          >
            {isUpdate ? 'Update' : 'Save'}
          </Button>
        </Stack>
      </form>
    </Modal>
  );
}
const SaveSearchModal = memo(SaveSearchModalComponent);

function useLiveUpdate({
  isLive,
  interval, // ms ago to refresh from
  refreshFrequency, // ms, how often to refresh
  onTimeRangeSelect,
  pause,
}: {
  isLive: boolean;
  interval: number;
  refreshFrequency: number;
  onTimeRangeSelect: (
    start: Date,
    end: Date,
    displayedTimeInputValue?: string | null,
  ) => void;
  pause: boolean;
}) {
  const documentState = useDocumentVisibility();
  const isDocumentVisible = documentState === 'visible';
  const [refreshOnVisible, setRefreshOnVisible] = useState(false);

  const refresh = useCallback(() => {
    onTimeRangeSelect(new Date(Date.now() - interval), new Date(), null);
  }, [onTimeRangeSelect, interval]);

  // When the user comes back to the app after switching tabs, we immediately refresh the list.
  useEffect(() => {
    if (refreshOnVisible && isDocumentVisible) {
      if (!pause) {
        refresh();
      }
      setRefreshOnVisible(false);
    }
  }, [refreshOnVisible, isDocumentVisible, pause, refresh]);

  const intervalRef = useRef<number | null>(null);
  useEffect(() => {
    if (isLive) {
      if (intervalRef.current) {
        window.clearInterval(intervalRef.current);
      }

      // only start interval if no queries are fetching
      if (!pause) {
        intervalRef.current = window.setInterval(() => {
          if (isDocumentVisible) {
            refresh();
          } else {
            setRefreshOnVisible(true);
          }
        }, refreshFrequency);
      }
    } else {
      if (intervalRef.current) {
        window.clearInterval(intervalRef.current);
      }
    }
    return () => {
      if (intervalRef.current) {
        window.clearInterval(intervalRef.current);
      }
    };
  }, [
    isLive,
    isDocumentVisible,
    onTimeRangeSelect,
    pause,
    refresh,
    refreshFrequency,
  ]);
}

/**
 * Takes in a input search config (user edited search config) and a default search config (saved search or source default config)
 * and returns a chart config.
 */
function useSearchedConfigToChartConfig(
  {
    select,
    source,
    whereLanguage,
    where,
    filters,
    orderBy,
    limitAfter,
    limitUntil,
  }: SearchConfig,
  defaultSearchConfig?: Partial<SearchConfig>,
) {
  const { data: sourceObj, isLoading } = useSource({
    id: source,
    kinds: [SourceKind.Log, SourceKind.Trace],
  });
  const defaultOrderBy = useDefaultOrderBy(source);

  return useMemo(() => {
    if (sourceObj != null) {
      const resolvedOrderBy =
        orderBy || defaultSearchConfig?.orderBy || defaultOrderBy;

      const chartConfig = buildSearchChartConfig(sourceObj, {
        where,
        whereLanguage,
        filters,
        select: select || defaultSearchConfig?.select || null,
        displayType: DisplayType.Search,
        ...(resolvedOrderBy != null ? { orderBy: resolvedOrderBy } : {}),
        limitAfter: limitAfter || defaultSearchConfig?.limitAfter,
        limitUntil: limitUntil || defaultSearchConfig?.limitUntil,
      });

      return {
        data: chartConfig,
      };
    }

    return { data: null, isLoading };
  }, [
    sourceObj,
    isLoading,
    select,
    filters,
    defaultSearchConfig,
    where,
    whereLanguage,
    defaultOrderBy,
    orderBy,
    limitAfter,
    limitUntil,
  ]);
}

const implicitDateTimePrefixes = [
  'toStartOf',
  'toUnixTimestamp',
  'toDateTime',
  'Timestamp',
] as const;

function optimizeDefaultOrderBy(
  timestampExpr: string,
  displayedTimestampExpr: string | undefined,
  sortingKey: string | undefined,
) {
  const orderByArr: string[] = [];

  const timestampExprParts = splitAndTrimWithBracket(timestampExpr);
  const keys = splitAndTrimWithBracket(sortingKey ?? '');
  keys.push(...timestampExprParts);
  if (displayedTimestampExpr) {
    keys.push(displayedTimestampExpr.trim());
  }
  for (const key of keys) {
    if (
      !orderByArr.includes(key) &&
      (implicitDateTimePrefixes.some(v => key.startsWith(v)) ||
        timestampExprParts.includes(key) ||
        displayedTimestampExpr?.trim() === key)
    ) {
      orderByArr.push(key);
    }
  }

  return orderByArr.length > 1
    ? `(${orderByArr.join(', ')}) DESC`
    : `${orderByArr[0]} DESC`;
}

export function useDefaultOrderBy(sourceID: string | undefined | null) {
  const { data: source } = useSource({
    id: sourceID,
    kinds: [SourceKind.Log, SourceKind.Trace],
  });
  const { data: tableMetadata } = useTableMetadata(tcFromSource(source));

  // When source changes, make sure select and orderby fields are set to default
  return useMemo(() => {
    // If no source, return undefined so that the orderBy is not set incorrectly
    if (!source) return undefined;
    const trimmedOrderBy = source.orderByExpression?.trim();
    if (trimmedOrderBy) return trimmedOrderBy;
    return optimizeDefaultOrderBy(
      source?.timestampValueExpression ?? '',
      source.displayedTimestampValueExpression,
      tableMetadata?.sorting_key,
    );
  }, [source, tableMetadata]);
}

function formatDroppedFiltersMessage(count: number): string {
  const noun = count === 1 ? 'filter' : 'filters';
  const verb = count === 1 ? 'was' : 'were';
  return `${count} ${noun} didn't apply to this source and ${verb} removed.`;
}

function formatDroppedGroupByMessage(dropped: string[]): string {
  const verb = dropped.length === 1 ? 'was' : 'were';
  return `Group by ${dropped.join(
    ', ',
  )} didn't apply to this source and ${verb} removed.`;
}

// This is outside as it needs to be a stable reference
const queryStateMap = {
  source: parseAsString,
  where: parseAsStringEncoded,
  select: parseAsStringEncoded,
  whereLanguage: parseAsStringEnum<'sql' | 'lucene'>(['sql', 'lucene']),
  filters: parseAsJsonEncoded<Filter[]>(),
  orderBy: parseAsStringEncoded,
  limitAfter: parseAsStringEncoded,
  limitUntil: parseAsStringEncoded,
};

/**
 * Route for a newly created saved search. The saved-search config params are
 * dropped so the page hydrates from the stored configuration; only the time
 * range is carried over, since it is not part of a saved search.
 *
 * Returned without `router.basePath` — `router.push` prepends it.
 */
export function buildSavedSearchNavigationUrl(
  savedSearchId: string,
  currentSearch: string,
) {
  const currentParams = new URLSearchParams(currentSearch);
  const timeRangeParams = new URLSearchParams();
  const from = currentParams.get('from');
  const to = currentParams.get('to');

  if (from != null && to != null) {
    timeRangeParams.set('from', from);
    timeRangeParams.set('to', to);

    // An explicit absolute range must stay in range mode on the saved search;
    // otherwise the default live-tail mode can take over.
    if (currentParams.get('isLive') === 'false') {
      timeRangeParams.set('isLive', 'false');
    }
  }

  const timeRangeSearch = timeRangeParams.toString();
  return `/search/${savedSearchId}${
    timeRangeSearch ? `?${timeRangeSearch}` : ''
  }`;
}

export function useSearchTelemetry({
  isAnyQueryFetching,
  isLive,
  sourceId,
}: {
  isAnyQueryFetching: boolean;
  /** When true the hook suppresses recording and emission so live-tail
   * background refetches do not flood the metric. */
  isLive: boolean;
  sourceId: string | null;
}) {
  const searchStartTimeRef = useRef<number | null>(null);
  const wasFetchingRef = useRef(false);
  // Whether the in-flight cycle began as a live-tail refresh, captured on the
  // rising edge so a mid-cycle isLive flip can't change how it's treated.
  const cycleIsLiveRef = useRef(false);

  // Snapshot latency_ms and source_id together so a later sourceId change does
  // not cause the emission effect to re-fire with stale latency data. `emit`
  // records whether this cycle should be reported to telemetry (user-initiated
  // searches only); latency is still surfaced for display in every case.
  const [completedSearch, setCompletedSearch] = useState<{
    latency_ms: number;
    source_id: string;
    emit: boolean;
  } | null>(null);

  useEffect(() => {
    if (isAnyQueryFetching) {
      // Start the timer once per fetch cycle (for live tail too — we display
      // its elapsed time, we just don't emit telemetry for it).
      if (!wasFetchingRef.current) {
        searchStartTimeRef.current = performance.now();
        cycleIsLiveRef.current = isLive;
        // Only blank the displayed timer for user-initiated searches. During
        // live tail we keep the previous value so it doesn't flicker between
        // background refreshes.
        if (!isLive) {
          setCompletedSearch(null);
        }
      }
      wasFetchingRef.current = true;
    } else {
      if (searchStartTimeRef.current != null) {
        setCompletedSearch({
          latency_ms: Math.round(
            performance.now() - searchStartTimeRef.current,
          ),
          source_id: sourceId ?? '',
          emit: !cycleIsLiveRef.current,
        });
        searchStartTimeRef.current = null;
      }
      wasFetchingRef.current = false;
    }
  }, [isAnyQueryFetching, isLive, sourceId]);

  // completedSearch is the only dep here — sourceId was snapshotted at
  // completion time so changing source after a finished search does not
  // re-emit the previous run's latency against the new source. Live-tail
  // cycles are recorded for display but flagged emit=false so they never flood
  // telemetry.
  useEffect(() => {
    if (completedSearch == null || !completedSearch.emit) return;
    recordAction('search executed', {
      latency_ms: completedSearch.latency_ms,
      source_id: completedSearch.source_id,
    });
  }, [completedSearch]);

  return { searchElapsedMs: completedSearch?.latency_ms ?? null };
}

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
  // Read again here, not passed down: this component re-renders from its own
  // query-state hooks without the wrapper, and must see the current path.
  const savedSearchId = getSavedSearchIdFromPath();
  const defaultTimeRange = useDefaultTimeRange('Past 15m');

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
  // SELECT grows with its text. On a phone that pushes the logs off the
  // screen, so the column editors stay closed until the user asks.
  const [columnsOpen, setColumnsOpen] = useState(false);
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
        limitAfter: searchedConfig.limitAfter ?? '',
        limitUntil: searchedConfig.limitUntil ?? '',
      },
      resetOptions: {
        keepDirtyValues: true,
        keepErrors: true,
      },
      resolver: zodResolver(SearchConfigSchema),
    });

  const inputSource = useWatch({ name: 'source', control });

  const defaultOrderBy = useDefaultOrderBy(inputSource);

  // The default search config to use when the user hasn't changed the search config
  const defaultSearchConfig = useMemo(() => {
    let _savedSearch = savedSearch;
    // Ensure to not use the saved search if the saved search id is not the same as the current saved search id
    if (!savedSearchId || savedSearch?.id !== savedSearchId) {
      _savedSearch = undefined;
    }
    // Ensure to not use the saved search if the input source is not the same as the saved search source
    if (inputSource !== savedSearch?.source) {
      _savedSearch = undefined;
    }
    return {
      select:
        _savedSearch?.select ??
        (searchedSource?.kind === SourceKind.Log ||
        searchedSource?.kind === SourceKind.Trace
          ? searchedSource.defaultTableSelectExpression
          : undefined),
      where: _savedSearch?.where ?? '',
      whereLanguage: _savedSearch?.whereLanguage ?? 'lucene',
      source: _savedSearch?.source,
      filters: _savedSearch?.filters ?? [],
      orderBy: _savedSearch?.orderBy || defaultOrderBy,
      limitAfter: _savedSearch?.limitAfter ?? '',
      limitUntil: _savedSearch?.limitUntil ?? '',
    };
  }, [searchedSource, inputSource, savedSearch, defaultOrderBy, savedSearchId]);

  // const { data: inputSourceObj } = useSource({ id: inputSource });
  const { data: inputSourceObjs } = useSources();
  const inputSourceObj = inputSourceObjs?.find(s => s.id === inputSource);

  const [displayedTimeInputValue, setDisplayedTimeInputValue] =
    useState('Live Tail');
  // The last time input the time query wrote, i.e. the applied range. User
  // typing goes through setDisplayedTimeInputValue, so it differs once edited.
  const [appliedTimeInputValue, setAppliedTimeInputValue] =
    useState('Live Tail');
  const setAppliedTimeInput = useCallback((value: string) => {
    setDisplayedTimeInputValue(value);
    setAppliedTimeInputValue(value);
  }, []);
  const isTimeInputEdited = displayedTimeInputValue !== appliedTimeInputValue;
  // The preset the window on screen came from. A picked "Last 1 days" stays
  // frozen until the next search, so its age alone can't say it's relative.
  const [windowPreset, setWindowPreset] = useState<WindowPreset | null>(null);

  const { isReady, searchedTimeRange, onSearch, onTimeRangeSelect } =
    useNewTimeQuery({
      initialDisplayValue: 'Live Tail',
      initialTimeRange: defaultTimeRange,
      showRelativeInterval: isLive ?? true,
      setDisplayedTimeInputValue: setAppliedTimeInput,
      updateInput: !isLive,
    });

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
        limitAfter: searchedConfig?.limitAfter ?? '',
        limitUntil: searchedConfig?.limitUntil ?? '',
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
        limitAfter: savedSearch.limitAfter ?? '',
        limitUntil: savedSearch.limitUntil ?? '',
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
        limitAfter: '',
        limitUntil: '',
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
        ({
          select,
          where,
          whereLanguage,
          source,
          filters,
          orderBy,
          limitAfter,
          limitUntil,
        }) => {
          setSearchedConfig({
            select,
            where,
            whereLanguage,
            source,
            filters,
            orderBy,
            limitAfter,
            limitUntil,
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

  const onTableScroll = useCallback(
    (scrollTop: number) => {
      // If the user scrolls a bit down, kick out of live mode
      if (scrollTop > 16 && isLive) {
        setIsLive(false);
      }
    },
    [isLive, setIsLive],
  );

  const onSidebarOpen = useCallback(() => {
    setIsLive(false);
  }, [setIsLive]);

  const [modelFormExpanded, setModelFormExpanded] = useState(false); // Used in local mode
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
      limitAfter: searchedConfig.limitAfter ?? '',
      limitUntil: searchedConfig.limitUntil ?? '',
    }),
    [
      chartSourceId,
      searchedConfig.filters,
      searchedConfig.orderBy,
      searchedConfig.limitAfter,
      searchedConfig.limitUntil,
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
  const deleteSavedSearch = useDeleteSavedSearch();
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

  const handleUpdateTags = useCallback(
    (newTags: string[]) => {
      if (savedSearch?.id) {
        updateSavedSearch.mutate(
          {
            id: savedSearch.id,
            name: savedSearch.name,
            select: searchedConfig.select ?? '',
            where: searchedConfig.where ?? '',
            whereLanguage:
              searchedConfig.whereLanguage ?? getStoredLanguage() ?? 'lucene',
            source: searchedConfig.source ?? '',
            orderBy: searchedConfig.orderBy ?? '',
            limitAfter: searchedConfig.limitAfter ?? '',
            limitUntil: searchedConfig.limitUntil ?? '',
            filters: searchedConfig.filters ?? [],
            tags: newTags,
          },
          {
            onSuccess: () => {
              notifications.show({
                color: 'green',
                message: 'Tags updated successfully',
              });
            },
            onError: () => {
              notifications.show({
                color: 'red',
                message: (
                  <>
                    An error occurred. <ContactSupportText />
                  </>
                ),
              });
            },
          },
        );
      }
    },
    [savedSearch, searchedConfig, updateSavedSearch],
  );

  const [newSourceModalOpened, setNewSourceModalOpened] = useState(false);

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

  // State for collapsing all expanded rows when resuming live tail
  const [collapseAllRows, setCollapseAllRows] = useState(false);

  const [refreshFrequency, setRefreshFrequency] = useQueryState(
    'refreshFrequency',
    parseAsInteger.withDefault(DEFAULT_REFRESH_FREQUENCY),
  );

  const updateRelativeTimeInputValue = useCallback(
    (interval: number) => {
      const label = getRelativeTimeOptionLabel(interval);
      if (label) {
        setAppliedTimeInput(label);
      }
    },
    [setAppliedTimeInput],
  );

  useEffect(() => {
    if (isReady && isLive) {
      updateRelativeTimeInputValue(interval);
    }
    // we only want this to run on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updateRelativeTimeInputValue, searchedConfig.source, isReady]);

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

  useLiveUpdate({
    isLive,
    interval,
    refreshFrequency,
    onTimeRangeSelect,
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
  });

  // This ensures we only render this conditionally on the client
  // otherwise we get SSR hydration issues
  const [shouldShowLiveModeHint, setShouldShowLiveModeHint] = useState(false);
  useEffect(() => {
    setShouldShowLiveModeHint(isLive === false);
  }, [isLive]);

  // Selected rows belong to one result set, so a live refresh would churn the
  // table under them. Same treatment as expanding a row: leave live tail, which
  // surfaces the Resume Live Tail button so the exit is visible and undoable.
  const onSelectedRowsChange = useCallback(
    (hasSelectedRows: boolean) => {
      if (hasSelectedRows && isLive) {
        setIsLive(false);
      }
    },
    [isLive, setIsLive],
  );

  // Callback to handle when rows are expanded - kick user out of live tail
  const onExpandedRowsChange = useCallback(
    (hasExpandedRows: boolean) => {
      if (hasExpandedRows && isLive) {
        setIsLive(false);
      }
    },
    [isLive, setIsLive],
  );

  const handleResumeLiveTail = useCallback(() => {
    setIsLive(true);
    updateRelativeTimeInputValue(interval);
    // Trigger collapsing all expanded rows
    setCollapseAllRows(true);
    // Reset the collapse trigger after a short delay
    setTimeout(() => setCollapseAllRows(false), 100);
  }, [interval, updateRelativeTimeInputValue, setIsLive]);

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
      setValue('select', newSelectArray.join(', '));
      if (selected) {
        const orderBy = getValues('orderBy') ?? '';
        const nextOrderBy = orderByAfterRemovingSelectItem(
          selected,
          orderBy,
          defaultSearchConfig.orderBy ?? '',
        );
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
    }) => {
      const qParams = new URLSearchParams({
        whereLanguage: whereLanguage || 'sql',
        from: searchedTimeRange[0].getTime().toString(),
        to: searchedTimeRange[1].getTime().toString(),
        isLive: 'false',
        liveInterval: interval.toString(),
      });

      // When generating a search based on a different source,
      // filters and select for the current source are not preserved.
      if (source && source.id !== searchedSource?.id) {
        qParams.append('where', where || '');
        qParams.append('source', source.id);
      } else {
        qParams.append('select', searchedConfig.select || '');
        qParams.append('where', where || searchedConfig.where || '');
        qParams.append('filters', JSON.stringify(searchedConfig.filters ?? []));
        qParams.append('source', searchedSource?.id || '');
      }

      return `/search?${qParams.toString()}`;
    },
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
  const directTraceRangeAppliedRef = useRef<string | null>(null);
  const directTraceFilterAppliedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isReady || !directTraceId) {
      directTraceRangeAppliedRef.current = null;
      return;
    }

    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.has('from') && searchParams.has('to')) {
      return;
    }

    if (directTraceRangeAppliedRef.current === directTraceId) {
      return;
    }

    directTraceRangeAppliedRef.current = directTraceId;
    setIsLive(false);
    const [start, end] = getDefaultDirectTraceDateRange();
    onTimeRangeSelect(start, end, null);
  }, [directTraceId, isReady, onTimeRangeSelect, setIsLive]);

  useEffect(() => {
    if (!directTraceId || !directTraceSource) {
      directTraceFilterAppliedRef.current = null;
      return;
    }

    const nextKey = `${directTraceSource.id}:${directTraceId}`;
    if (directTraceFilterAppliedRef.current === nextKey) {
      return;
    }

    directTraceFilterAppliedRef.current = nextKey;
    setIsLive(false);
    setSearchedConfig({
      source: directTraceSource.id,
      where: buildDirectTraceWhereClause(
        directTraceSource.traceIdExpression,
        directTraceId,
      ),
      whereLanguage: 'sql',
      filters: [],
    });
  }, [directTraceId, directTraceSource, setIsLive, setSearchedConfig]);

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

  const histogramTimeChartConfig = useMemo(() => {
    if (chartConfig == null) {
      return undefined;
    }

    const groupBy = resolveSearchGroupBy(groupByParam, searchedSource);
    return {
      ...chartConfig,
      select: [
        {
          aggFn: 'count',
          aggCondition: '',
          valueExpression: '',
        },
      ],
      orderBy: undefined,
      granularity: 'auto',
      dateRange: searchedTimeRange,
      displayType: DisplayType.StackedBar,
      // Everything but the table's select and sort can reference an alias,
      // including the body, timestamp and sample-weight expressions.
      with: getReferencedWithClauses(aliasWith, [
        JSON.stringify({ ...chartConfig, select: '', orderBy: '' }),
        groupBy ?? '',
      ]),
      // Preserve the original table select string for "View Events" links.
      // convertToTimeChartConfig drops it from the query key.
      eventTableSelect: searchedConfig.select ?? undefined,
      // Never align to granularity boundaries on the search page: the histogram
      // and total count must reflect the user's exact selected range so they
      // match the rows shown in the results table. Aligning to bucket
      // boundaries (e.g. expanding a 2s selection to a 15s bucket) inflates
      // the count beyond what the table shows. In live mode this also avoids
      // stale cached data from an unchanging aligned end date.
      alignDateRangeToGranularity: false,
      // Make sure the end date is inclusive so that the histogram and table counts match
      dateRangeEndInclusive: true,
      groupBy,
    } satisfies BuilderChartConfigWithDateRange;
  }, [
    chartConfig,
    searchedSource,
    aliasWith,
    searchedTimeRange,
    searchedConfig.select,
    groupByParam,
  ]);

  // The default severity/status grouping reads without a legend.
  const isCustomGroupBy = isCustomSearchGroupBy(groupByParam, searchedSource);

  // A high-cardinality custom group by can exceed the count query's row limit
  // and truncate the summed total, so totals use the default grouping. Without
  // a custom group by, this is the histogram config itself so the two share one
  // query.
  const totalCountConfig = useMemo(
    () =>
      isCustomGroupBy && histogramTimeChartConfig != null
        ? {
            ...histogramTimeChartConfig,
            groupBy: resolveSearchGroupBy(null, searchedSource),
          }
        : histogramTimeChartConfig,
    [isCustomGroupBy, histogramTimeChartConfig, searchedSource],
  );

  // The RED/Heatmap area renders only where it fits: not on a compact viewport,
  // and not with a custom group-by, which the RED tiles' fixed grouping can't
  // honor (the histogram can). The chart branch, the switch and the live-tail
  // guard all read this, so they agree on which chart shows.
  const traceChartsSource =
    traceRedMetricsSource != null && !isCompact && !isCustomGroupBy
      ? traceRedMetricsSource
      : null;

  // Base config for the trace heatmap, like the delta-view heatmap's. The
  // table's sort is dropped: the chart keys its uPlot instance on the config,
  // so sorting a column would otherwise rebuild it.
  const traceHeatmapChartConfig = useMemo(
    () =>
      chartConfig == null
        ? undefined
        : ({
            ...chartConfig,
            orderBy: undefined,
            dateRange: searchedTimeRange,
            with: aliasWith,
          } satisfies BuilderChartConfigWithDateRange),
    [chartConfig, searchedTimeRange, aliasWith],
  );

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

  const onFormSubmit = useCallback<FormEventHandler<HTMLFormElement>>(
    e => {
      e.preventDefault();
      onSubmit();
      return false;
    },
    [onSubmit],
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

  const handleTimeRangeSelect = useCallback(
    (d1: Date, d2: Date) => {
      onTimeRangeSelect(d1, d2);
      setIsLive(false);
    },
    [onTimeRangeSelect, setIsLive],
  );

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

  const filtersChartConfig = useMemo<BuilderChartConfigWithDateRange>(() => {
    const overrides = {
      orderBy: undefined,
      dateRange: searchedTimeRange,
      with: aliasWith,
    } as const;
    return chartConfig
      ? {
          ...chartConfig,
          ...overrides,
        }
      : {
          timestampValueExpression: '',
          connection: '',
          from: {
            databaseName: '',
            tableName: '',
          },
          where: '',
          select: '',
          ...overrides,
        };
  }, [chartConfig, searchedTimeRange, aliasWith]);

  const openNewSourceModal = useCallback(() => {
    setNewSourceModalOpened(true);
  }, []);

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

  const [isSourceSchemaPreviewOpen, setIsSourceSchemaPreviewOpen] =
    useState(false);

  const onTimePickerSearch = useCallback(
    (range: string) => {
      setIsLive(false);
      setWindowPreset(
        getPresetWindow(range, performance.timeOrigin + performance.now()),
      );
      onSearch(range);
    },
    [setIsLive, onSearch],
  );

  const onTimePickerRelativeSearch = useCallback(
    (rangeMs: number) => {
      const _range = parseRelativeTimeQuery(rangeMs);
      setIsLive(true);
      setInterval(rangeMs);
      onTimeRangeSelect(_range[0], _range[1], null);
    },
    [setIsLive, setInterval, onTimeRangeSelect],
  );
  const directTraceFocusDate = useMemo(
    () =>
      new Date(
        (searchedTimeRange[0].getTime() + searchedTimeRange[1].getTime()) / 2,
      ),
    [searchedTimeRange],
  );

  const onDirectTraceSourceChange = useCallback(
    (sourceId: string | null) => {
      setIsLive(false);
      if (sourceId == null) {
        directTraceFilterAppliedRef.current = null;
        setSearchedConfig({
          source: null,
          where: '',
          whereLanguage: getStoredLanguage() ?? 'lucene',
          filters: [],
        });
        return;
      }

      const nextSource = sources?.find(
        (source): source is Extract<TSource, { kind: SourceKind.Trace }> =>
          source.id === sourceId && isTraceSource(source),
      );
      if (!nextSource || !directTraceId) {
        return;
      }

      setSearchedConfig({
        source: nextSource.id,
        where: buildDirectTraceWhereClause(
          nextSource.traceIdExpression,
          directTraceId,
        ),
        whereLanguage: 'sql',
        filters: [],
      });
    },
    [directTraceId, setIsLive, setSearchedConfig, sources],
  );

  const closeDirectTraceSidePanel = useCallback(() => {
    setDirectTraceId(null);
  }, [setDirectTraceId]);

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

  const onModelFormExpandClose = useCallback(() => {
    setModelFormExpanded(false);
  }, [setModelFormExpanded]);

  // `Edit source` (singular): operate on the currently selected source.
  // Local mode opens the inline edit modal seeded with `inputSource`;
  // non-local uses a hard navigation so the page's `useQueryStates`
  // (source/where/select/whereLanguage/filters/orderBy) can't merge
  // stale /search state into the destination URL, and so
  // `router.basePath` is correctly prepended for the /clickstack build.
  const onEditCurrentSource = useCallback(() => {
    if (IS_LOCAL_MODE) {
      setModelFormExpanded(true);
      return;
    }
    if (inputSource) {
      window.location.assign(`${router.basePath}/team#source-${inputSource}`);
    } else {
      window.location.assign(`${router.basePath}/team`);
    }
  }, [inputSource, setModelFormExpanded]);

  // `Manage sources`: open the all-sources list view. Only wired in
  // non-local mode; local has no list-view surface so the menu item
  // hides itself when this prop is undefined. We use `window.location`
  // for a hard navigation instead of `router.push` so the page's
  // `useQueryStates` (source/where/select/whereLanguage/filters/orderBy)
  // can't restore its state into the new URL during the client-side
  // transition, and so `router.basePath` is correctly prepended for
  // the /clickstack build.
  const onManageSources = useMemo(() => {
    if (IS_LOCAL_MODE) return undefined;
    return () => {
      window.location.assign(`${router.basePath}/team`);
    };
  }, []);

  const setNewSourceModalClosed = useCallback(
    () => setNewSourceModalOpened(false),
    [setNewSourceModalOpened],
  );

  const onNewSourceCreate = useCallback(
    (newSource: TSource) => {
      setValue('source', newSource.id);
      setNewSourceModalClosed();
    },
    [setValue, setNewSourceModalClosed],
  );

  const columnFields = (allowMultiline: boolean, stacked: boolean) => {
    const select = (
      <SQLInlineEditorControlled
        tableConnection={inputSourceTableConnection}
        control={control}
        name="select"
        defaultValue={defaultSearchConfig.select}
        placeholder={defaultSearchConfig.select || 'SELECT Columns'}
        onSubmit={onSubmit}
        label="SELECT"
        size="xs"
        allowMultiline={allowMultiline}
        dateRange={searchedTimeRange}
        sourceId={inputSource}
      />
    );
    const orderBy = (
      <SQLInlineEditorControlled
        tableConnection={inputSourceTableConnection}
        control={control}
        name="orderBy"
        defaultValue={defaultSearchConfig.orderBy}
        onSubmit={onSubmit}
        label="ORDER BY"
        size="xs"
        allowMultiline={allowMultiline}
        dateRange={searchedTimeRange}
        sourceId={inputSource}
      />
    );
    const limitAfter = (
      <SQLInlineEditorControlled
        tableConnection={inputSourceTableConnection}
        control={control}
        name="limitAfter"
        defaultValue={defaultSearchConfig.limitAfter}
        onSubmit={onSubmit}
        label="AFTER"
        placeholder="start_expr"
        size="xs"
        allowMultiline={allowMultiline}
        dateRange={searchedTimeRange}
        sourceId={inputSource}
      />
    );
    const limitUntil = (
      <SQLInlineEditorControlled
        tableConnection={inputSourceTableConnection}
        control={control}
        name="limitUntil"
        defaultValue={defaultSearchConfig.limitUntil}
        onSubmit={onSubmit}
        label="UNTIL"
        placeholder="end_expr"
        size="xs"
        allowMultiline={allowMultiline}
        dateRange={searchedTimeRange}
        sourceId={inputSource}
      />
    );
    const limitClause = (
      <Flex
        gap="sm"
        style={{ maxWidth: 720, width: '100%' }}
        data-testid="limit-range-fields"
      >
        <Box style={{ flex: '1 1 0%', minWidth: 140 }}>{limitAfter}</Box>
        <Box style={{ flex: '1 1 0%', minWidth: 140 }}>{limitUntil}</Box>
      </Flex>
    );
    if (stacked) {
      return (
        <>
          {select}
          {orderBy}
          {limitClause}
        </>
      );
    }
    return (
      <Flex
        direction="column"
        gap="xs"
        style={{ flex: '1 1 0%', minWidth: 0 }}
      >
        <Flex gap="sm" align="flex-start">
          <Box style={{ flex: '1 1 0%', minWidth: 100 }}>{select}</Box>
          <Box style={{ maxWidth: 400, width: '20%' }}>{orderBy}</Box>
        </Flex>
        {limitClause}
      </Flex>
    );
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
        <Stack mt="xs" mx="xs" gap="xs">
          <Group justify="space-between">
            <Breadcrumbs fz="sm">
              <Anchor component={Link} href="/search/list" fz="sm" c="dimmed">
                Saved Searches
              </Anchor>
              <Text fz="sm" c="dimmed" maw={400} truncate="end">
                {savedSearch.name}
              </Text>
            </Breadcrumbs>
            <Text size="xs" c="dimmed">
              {savedSearch.createdBy && (
                <span>
                  Created by{' '}
                  {savedSearch.createdBy.name || savedSearch.createdBy.email}
                  .{' '}
                </span>
              )}
              {savedSearch.updatedAt && (
                <Tooltip
                  label={
                    <>
                      <FormatTime
                        value={savedSearch.updatedAt}
                        format="short"
                      />
                      {savedSearch.updatedBy
                        ? ` by ${
                            savedSearch.updatedBy.name ||
                            savedSearch.updatedBy.email
                          }`
                        : ''}
                    </>
                  }
                >
                  <span>{`Updated ${formatDistanceToNow(
                    new Date(savedSearch.updatedAt),
                    { addSuffix: true },
                  )}.`}</span>
                </Tooltip>
              )}
            </Text>
          </Group>
          <Group justify="space-between" align="flex-end">
            <InlineNameInput
              key={savedSearch.id}
              value={savedSearch.name ?? ''}
              placeholder="Untitled search"
              aria-label="Saved search name"
              size="md"
              headingLevel={3}
              data-testid="saved-search-name"
              onCommit={editedName =>
                updateSavedSearch
                  .mutateAsync({
                    id: savedSearch.id,
                    name: editedName,
                  })
                  .catch(error => {
                    notifications.show({
                      color: 'red',
                      title: 'Unable to save search',
                      message:
                        error instanceof Error
                          ? error.message.slice(0, 100)
                          : 'An error occurred while renaming your saved search.',
                    });
                    throw error;
                  })
              }
            />

            <Group gap="xs">
              <FavoriteButton
                resourceType="savedSearch"
                resourceId={savedSearch.id}
              />
              <Tags
                allowCreate
                values={savedSearch.tags || []}
                onChange={handleUpdateTags}
              >
                <Button
                  data-testid="tags-button"
                  variant="secondary"
                  size="xs"
                  style={{ flexShrink: 0 }}
                >
                  <IconTags size={14} className="me-1" />
                  {savedSearch.tags?.length || 0}
                </Button>
              </Tags>

              <ResourceTerraformPopover
                resource={{
                  type: 'saved_search',
                  id: savedSearch.id,
                  name: savedSearch.name,
                }}
              />

              <SearchPageActionBar
                onClickDeleteSavedSearch={() => {
                  deleteSavedSearch.mutate(savedSearch?.id ?? '', {
                    onSuccess: () => {
                      router.push('/search/list');
                    },
                  });
                }}
                onClickSaveAsNew={() => {
                  openSaveSearchModal('create');
                }}
              />
            </Group>
          </Group>
        </Stack>
      )}
      <form
        data-testid="search-form"
        onSubmit={onFormSubmit}
        className={searchPageStyles.searchForm}
      >
        {/* <DevTool control={control} /> */}
        <Flex
          gap={isCompact ? 'xs' : 'sm'}
          px="sm"
          pt={isCompact ? 4 : 'sm'}
          wrap={isCompact ? 'wrap' : 'nowrap'}
          align="flex-start"
        >
          <SourceSelectControlled
            key={`${savedSearchId}`}
            size="xs"
            control={control}
            name="source"
            onCreate={openNewSourceModal}
            onEdit={onEditCurrentSource}
            onManageSources={onManageSources}
            onSchemaPreview={() => setIsSourceSchemaPreviewOpen(true)}
            isSchemaPreviewEnabled={isSourceSchemaPreviewEnabled(
              inputSourceObj,
            )}
            allowedSourceKinds={ALLOWED_SOURCE_KINDS}
            data-testid="source-selector"
            style={
              isCompact ? { flex: '1 1 140px', minWidth: 0 } : { minWidth: 150 }
            }
          />
          <SourceSchemaPreview
            source={inputSourceObj}
            controlled
            open={isSourceSchemaPreviewOpen}
            onClose={() => setIsSourceSchemaPreviewOpen(false)}
          />
          {!isCompact && columnFields(true, false)}
          <>
            {!savedSearchId ? (
              <Button
                data-testid="save-search-button"
                variant="secondary"
                size="xs"
                onClick={onSaveSearch}
                style={{ flexShrink: 0 }}
              >
                Save
              </Button>
            ) : (
              <Button
                data-testid="update-search-button"
                variant="secondary"
                size="xs"
                onClick={() => {
                  openSaveSearchModal('update');
                }}
                style={{ flexShrink: 0 }}
              >
                Update
              </Button>
            )}
            {!IS_LOCAL_MODE && (
              <Button
                data-testid="alerts-button"
                variant="secondary"
                size="xs"
                onClick={openAlertModal}
                style={{ flexShrink: 0 }}
              >
                <Group gap={4}>
                  Alerts
                  <AlertStatusIcon alerts={savedSearch?.alerts} />
                </Group>
              </Button>
            )}
            {isCompact && (
              <Button
                variant="subtle"
                size="xs"
                style={{ flexShrink: 0 }}
                aria-expanded={columnsOpen}
                onClick={() => setColumnsOpen(open => !open)}
              >
                {columnsOpen ? 'Hide columns' : 'Columns'}
              </Button>
            )}
          </>
        </Flex>
        {isCompact && columnsOpen && (
          <Flex direction="column" gap={4} px="sm" pt={4}>
            {columnFields(false, true)}
          </Flex>
        )}
        <SourceEditModal
          opened={modelFormExpanded}
          onClose={onModelFormExpandClose}
          inputSource={inputSource}
        />
        <NewSourceModal
          opened={newSourceModalOpened}
          onClose={setNewSourceModalClosed}
          onCreate={onNewSourceCreate}
        />
        <Flex
          gap={isCompact ? 'xs' : 'sm'}
          mt={isCompact ? 4 : 'sm'}
          px="sm"
          wrap="wrap"
        >
          <SearchWhereInput
            tableConnection={inputSourceTableConnection}
            control={control}
            name="where"
            onSubmit={onSubmit}
            sqlQueryHistoryType={QUERY_LOCAL_STORAGE.SEARCH_SQL}
            luceneQueryHistoryType={QUERY_LOCAL_STORAGE.SEARCH_LUCENE}
            enableHotkey
            data-testid="search-input"
            minWidth="min(600px, 100%)"
            dateRange={searchedTimeRange}
            sourceId={inputSource}
            size="xs"
          />
          <Flex
            gap="sm"
            style={{ flex: '0 1 500px', minWidth: 0 }}
            align="flex-start"
          >
            <TimePicker
              data-testid="time-picker"
              inputValue={displayedTimeInputValue}
              setInputValue={setDisplayedTimeInputValue}
              onSearch={onTimePickerSearch}
              onRelativeSearch={onTimePickerRelativeSearch}
              showLive={analysisMode === 'results' && !isHeatmapChartVisible}
              isLiveMode={isLive}
              // Default to relative time mode if the user has made changes to interval and reloaded.
              defaultRelativeTimeMode={
                isLive && interval !== LIVE_TAIL_DURATION_MS
              }
              width="100%"
              size="xs"
            />
            {isLive && (
              <Tooltip label="Live tail refresh interval">
                <Box style={{ width: 80, minWidth: 80, flexShrink: 0 }}>
                  <Select
                    size="xs"
                    w="100%"
                    data={LIVE_TAIL_REFRESH_FREQUENCY_OPTIONS}
                    value={String(refreshFrequency)}
                    onChange={value =>
                      setRefreshFrequency(value ? parseInt(value, 10) : null)
                    }
                    allowDeselect={false}
                    comboboxProps={{
                      withinPortal: true,
                      zIndex: 1000,
                    }}
                  />
                </Box>
              </Tooltip>
            )}
            <SearchSubmitButton isFormStateDirty={formState.isDirty} />
          </Flex>
        </Flex>
        <ActiveFilterPills
          searchFilters={searchFilters}
          chartConfig={filtersChartConfig}
          dateTimeColumns={dateTimeColumns}
          patternFilters={patternFilters}
          onRemovePatternFilter={removePatternFilter}
          mt={6}
        />
      </form>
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
          <EmptyState
            h="100%"
            icon={<IconStack2 size={32} />}
            title="No data to display"
            description="Select a source and click the play button to query data."
          />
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
              {analysisMode === 'pattern' &&
                histogramTimeChartConfig != null &&
                totalCountConfig != null && (
                  <Flex direction="column" w="100%" gap="0px" mih="0" miw={0}>
                    <Box className={searchPageStyles.searchStatsContainer}>
                      <Group
                        justify="space-between"
                        align="center"
                        style={{ width: '100%' }}
                      >
                        <SearchResultsCountGroup
                          isFilterSidebarCollapsed={filtersCollapsed}
                          onExpandFilters={expandFilters}
                          totalCountConfig={totalCountConfig}
                          groupBy={histogramGroupBySelect}
                          stats={
                            <SearchNumRows
                              config={{
                                ...chartConfig,
                                dateRange: searchedTimeRange,
                              }}
                              enabled={isReady}
                              searchElapsedMs={searchElapsedMs}
                              isSearching={isAnyQueryFetching}
                              isLiveTail={isLive ?? false}
                            />
                          }
                        />
                        <GeneratedSqlButton
                          config={{
                            ...chartConfig,
                            dateRange: searchedTimeRange,
                          }}
                          sqlConfig={histogramTimeChartConfig ?? undefined}
                          enabled={isReady}
                        />
                      </Group>
                    </Box>
                    {!hasQueryError && (
                      <Box
                        className={
                          isCompact
                            ? `${searchPageStyles.timeChartContainer} ${searchPageStyles.timeChartContainerCompact}`
                            : searchPageStyles.timeChartContainer
                        }
                        mih="0"
                      >
                        <DBTimeChart
                          sourceId={searchedConfig.source ?? undefined}
                          showLegend={isCustomGroupBy}
                          config={histogramTimeChartConfig}
                          enabled={isReady}
                          showDisplaySwitcher={false}
                          showMVOptimizationIndicator={false}
                          showDateRangeIndicator={false}
                          queryKeyPrefix={QUERY_KEY_PREFIX}
                          onTimeRangeSelect={handleTimeRangeSelect}
                          onFocusSeries={handleFocusSeries}
                        />
                      </Box>
                    )}
                    <Box flex="1" mih="0" px="sm">
                      <PatternTable
                        source={searchedSource}
                        config={{
                          ...chartConfig,
                          dateRange: searchedTimeRange,
                          // Carry the source's select-alias definitions so the
                          // rebuilt pattern query can filter on aliased columns
                          // (e.g. `ServiceName as service`) without hitting
                          // "Unknown identifier". Mirrors the results,
                          // histogram, and heatmap configs.
                          with: aliasWith,
                        }}
                        bodyValueExpression={
                          searchedSource
                            ? (getEventBody(searchedSource) ?? '')
                            : (chartConfig.implicitColumnExpression ?? '')
                        }
                        patternColumn={patternColumn}
                        draftPatternColumn={draftPatternColumn}
                        onDraftPatternColumnChange={setDraftPatternColumn}
                        onSubmit={onSubmit}
                        onPatternFilter={addPatternFilter}
                        totalCountConfig={totalCountConfig}
                        totalCountQueryKeyPrefix={QUERY_KEY_PREFIX}
                      />
                    </Box>
                  </Flex>
                )}
              {analysisMode === 'delta' &&
                searchedSource != null &&
                isTraceSource(searchedSource) && (
                  <Flex direction="column" mih="0" miw={0} flex="1">
                    {filtersCollapsed && (
                      <Box className={searchPageStyles.searchStatsContainer}>
                        <ExpandFiltersButton onExpand={expandFilters} />
                      </Box>
                    )}
                    <Box flex="1" mih="0">
                      <DBSearchHeatmapChart
                        chartConfig={{
                          ...chartConfig,
                          dateRange: searchedTimeRange,
                          with: aliasWith,
                        }}
                        isReady={isReady}
                        source={searchedSource}
                        onAddFilter={searchFilters.setFilterValue}
                      />
                    </Box>
                  </Flex>
                )}
              {analysisMode === 'results' && (
                <Flex direction="column" mih="0" miw={0}>
                  {chartConfig &&
                    histogramTimeChartConfig &&
                    totalCountConfig && (
                      <>
                        <Box className={searchPageStyles.searchStatsContainer}>
                          <Group
                            justify="space-between"
                            align="center"
                            style={{ width: '100%' }}
                          >
                            <SearchResultsCountGroup
                              isFilterSidebarCollapsed={filtersCollapsed}
                              onExpandFilters={expandFilters}
                              totalCountConfig={totalCountConfig}
                              enableParallelQueries
                              // The heatmap doesn't group.
                              groupBy={
                                isHeatmapChartVisible
                                  ? null
                                  : histogramGroupBySelect
                              }
                              stats={
                                <SearchNumRows
                                  config={{
                                    ...chartConfig,
                                    dateRange: searchedTimeRange,
                                  }}
                                  enabled={isReady}
                                  searchElapsedMs={searchElapsedMs}
                                  isSearching={isAnyQueryFetching}
                                  isLiveTail={isLive ?? false}
                                />
                              }
                            />
                            <Group gap="sm" align="center">
                              {traceChartsSource != null && (
                                <SegmentedControl
                                  size="xs"
                                  value={traceChartMode}
                                  // RED is the default, so it clears the param
                                  // rather than writing traceChartMode=red.
                                  onChange={v =>
                                    setTraceChartMode(
                                      TRACE_CHART_MODES.find(
                                        mode => mode === v && mode !== 'red',
                                      ) ?? null,
                                    )
                                  }
                                  data={[
                                    { label: 'RED', value: 'red' },
                                    { label: 'Heatmap', value: 'heatmap' },
                                  ]}
                                />
                              )}
                              {shouldShowLiveModeHint &&
                                denoiseResults != true &&
                                !isHeatmapChartVisible && (
                                  <ResumeLiveTailButton
                                    handleResumeLiveTail={handleResumeLiveTail}
                                  />
                                )}
                              <GeneratedSqlButton
                                config={{
                                  ...chartConfig,
                                  dateRange: searchedTimeRange,
                                }}
                                sqlConfig={
                                  histogramTimeChartConfig ?? undefined
                                }
                                enabled={isReady}
                              />
                            </Group>
                          </Group>
                        </Box>
                        {!hasQueryError &&
                          // RED/Heatmap where it fits, else the histogram; see
                          // traceChartsSource for when each one renders.
                          (traceChartsSource != null &&
                          traceHeatmapChartConfig != null ? (
                            <Box
                              className={searchPageStyles.timeChartContainer}
                              mih="0"
                              h={240}
                            >
                              <TraceRedMetricsChart
                                mode={traceChartMode}
                                histogramTimeChartConfig={
                                  histogramTimeChartConfig
                                }
                                heatmapChartConfig={traceHeatmapChartConfig}
                                source={traceChartsSource}
                                isReady={isReady}
                                queryKeyPrefix={RED_QUERY_KEY_PREFIX}
                                throughputQueryKeyPrefix={QUERY_KEY_PREFIX}
                                onTimeRangeSelect={handleTimeRangeSelect}
                                onFocusSeries={handleFocusSeries}
                              />
                            </Box>
                          ) : (
                            <Box
                              className={
                                isCompact
                                  ? `${searchPageStyles.timeChartContainer} ${searchPageStyles.timeChartContainerCompact}`
                                  : searchPageStyles.timeChartContainer
                              }
                              mih="0"
                            >
                              <DBTimeChart
                                sourceId={searchedConfig.source ?? undefined}
                                showLegend={isCustomGroupBy}
                                config={histogramTimeChartConfig}
                                enabled={isReady}
                                showDisplaySwitcher={false}
                                showMVOptimizationIndicator={false}
                                showDateRangeIndicator={false}
                                queryKeyPrefix={QUERY_KEY_PREFIX}
                                onTimeRangeSelect={handleTimeRangeSelect}
                                onFocusSeries={handleFocusSeries}
                                enableParallelQueries
                              />
                            </Box>
                          ))}
                      </>
                    )}
                  {hasQueryError && queryError ? (
                    <>
                      <div className="h-100 w-100 px-4 mt-4 align-items-center justify-content-center text-muted overflow-auto">
                        {whereSuggestions && whereSuggestions.length > 0 && (
                          <Box mb="xl">
                            <Text size="lg">
                              <b>Query Helper</b>
                            </Text>
                            <Grid>
                              {whereSuggestions!.map(s => (
                                <Fragment key={s.corrected()}>
                                  <Grid.Col span={10}>
                                    <Text>{s.userMessage('where')}</Text>
                                  </Grid.Col>
                                  <Grid.Col span={2}>
                                    <Button
                                      onClick={() =>
                                        setValue('where', s.corrected())
                                      }
                                    >
                                      Accept
                                    </Button>
                                  </Grid.Col>
                                </Fragment>
                              ))}
                            </Grid>
                          </Box>
                        )}
                        <Box mt="sm">
                          <Text my="sm" size="sm">
                            Error encountered for query with inputs:
                          </Text>
                          <Paper
                            flex="auto"
                            p={'sm'}
                            shadow="none"
                            radius="sm"
                            style={{ overflow: 'hidden' }}
                          >
                            <Grid>
                              <Grid.Col span={2}>
                                <Text>SELECT</Text>
                              </Grid.Col>
                              <Grid.Col span={10}>
                                <SQLPreview
                                  data={`${chartConfig.select as string}`}
                                  formatData={false}
                                />
                              </Grid.Col>
                              <Grid.Col span={2}>
                                <Text>ORDER BY</Text>
                              </Grid.Col>
                              <Grid.Col span={10}>
                                <SQLPreview
                                  data={`${chartConfig.orderBy}`}
                                  formatData={false}
                                />
                              </Grid.Col>
                              {chartConfig.limit?.after ? (
                                <>
                                  <Grid.Col span={2}>
                                    <Text>AFTER</Text>
                                  </Grid.Col>
                                  <Grid.Col span={10}>
                                    <SQLPreview
                                      data={chartConfig.limit.after}
                                      formatData={false}
                                    />
                                  </Grid.Col>
                                </>
                              ) : null}
                              {chartConfig.limit?.until ? (
                                <>
                                  <Grid.Col span={2}>
                                    <Text>UNTIL</Text>
                                  </Grid.Col>
                                  <Grid.Col span={10}>
                                    <SQLPreview
                                      data={chartConfig.limit.until}
                                      formatData={false}
                                    />
                                  </Grid.Col>
                                </>
                              ) : null}
                              <Grid.Col span={2}>
                                <Text>
                                  {chartConfig.whereLanguage === 'lucene'
                                    ? 'Searched For'
                                    : 'WHERE'}
                                </Text>
                              </Grid.Col>
                              <Grid.Col span={10}>
                                {chartConfig.whereLanguage === 'lucene' ? (
                                  <CodeMirror
                                    indentWithTab={false}
                                    value={chartConfig.where}
                                    theme="dark"
                                    basicSetup={{
                                      lineNumbers: false,
                                      foldGutter: false,
                                      highlightActiveLine: false,
                                      highlightActiveLineGutter: false,
                                    }}
                                    editable={false}
                                  />
                                ) : (
                                  <SQLPreview data={`${chartConfig.where}`} />
                                )}
                              </Grid.Col>
                            </Grid>
                          </Paper>
                        </Box>
                        <Box mt="lg">
                          <Text my="sm" size="sm">
                            Error Message:
                          </Text>
                          <Code
                            block
                            style={{
                              whiteSpace: 'pre-wrap',
                            }}
                          >
                            {queryError.message}
                          </Code>
                        </Box>
                        {queryError instanceof ClickHouseQueryError && (
                          <Box mt="lg">
                            <Text my="sm" size="sm">
                              Original Query:
                            </Text>
                            <Code
                              block
                              style={{
                                whiteSpace: 'pre-wrap',
                              }}
                            >
                              <SQLPreview
                                data={queryError.query}
                                formatData
                                enableLineWrapping
                              />
                            </Code>
                          </Box>
                        )}
                      </div>
                    </>
                  ) : (
                    <Box
                      flex="1"
                      mih="0"
                      px="sm"
                      data-testid="search-results-panel"
                    >
                      {chartConfig &&
                        searchedConfig.source &&
                        dbSqlRowTableConfig && (
                          <DBSqlRowTableWithSideBar
                            context={rowTableContext}
                            config={dbSqlRowTableConfig}
                            sourceId={searchedConfig.source}
                            tableId={columnSizeTableId}
                            keepOpenSelector={
                              SEARCH_RESULTS_PANEL_KEEP_OPEN_SELECTOR
                            }
                            onSidebarOpen={onSidebarOpen}
                            onExpandedRowsChange={onExpandedRowsChange}
                            enabled={isReady}
                            isLive={isLive ?? true}
                            queryKeyPrefix={QUERY_KEY_PREFIX}
                            onScroll={onTableScroll}
                            onError={handleTableError}
                            denoiseResults={denoiseResults}
                            collapseAllRows={collapseAllRows}
                            onSortingChange={onSortingChange}
                            initialSortBy={initialSortBy}
                            enableSmallFirstWindow
                            enableRowSelection
                            selectionResetKey={selectionResetKey}
                            onSelectedRowsChange={onSelectedRowsChange}
                            onResolvedColumnsChange={onResolvedColumnsChange}
                          />
                        )}
                    </Box>
                  )}
                </Flex>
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
