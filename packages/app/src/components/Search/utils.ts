import {
  AggregateFunction,
  BuilderSavedChartConfig,
  SourceKind,
  TSource,
} from '@hyperdx/common-utils/dist/types';

import { DEFAULT_CHART_CONFIG } from '@/ChartUtils';
import { SearchConfig } from '@/types';
import { encodeJsonUrlParamValue } from '@/utils/urlParamEncoding';

export const ALLOWED_SOURCE_KINDS = [SourceKind.Log, SourceKind.Trace];

export const QUERY_KEY_PREFIX = 'search';
// The RED tiles are auxiliary viz, not the results query, so they key their
// queries under a separate prefix to stay out of the `search executed`
// telemetry (which matches [QUERY_KEY_PREFIX] only). Otherwise the slow
// avg/p95/p99 duration query would become what the reported search latency
// measures. The live-tail pause, on the other hand, does wait on this prefix
// (see the pause signal in DBSearchPage) so live ticks don't stack fresh
// quantile scans.
export const RED_QUERY_KEY_PREFIX = `${QUERY_KEY_PREFIX}-red`;

// Clicks inside the results panel keep the row side panel open (so users can
// scroll the table or select a different row); clicks anywhere else on the page
// dismiss it.
export const SEARCH_RESULTS_PANEL_KEEP_OPEN_SELECTOR =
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

export function formatDroppedFiltersMessage(count: number): string {
  const noun = count === 1 ? 'filter' : 'filters';
  const verb = count === 1 ? 'was' : 'were';
  return `${count} ${noun} didn't apply to this source and ${verb} removed.`;
}

export function formatDroppedGroupByMessage(dropped: string[]): string {
  const verb = dropped.length === 1 ? 'was' : 'were';
  return `Group by ${dropped.join(
    ', ',
  )} didn't apply to this source and ${verb} removed.`;
}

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

/**
 * A search page URL for a where clause over the searched time range, as the
 * row side panel's "search for this" links use.
 */
export function buildSearchUrl({
  where,
  whereLanguage,
  source,
  searchedConfig,
  searchedSourceId,
  searchedTimeRange,
  liveInterval,
}: {
  where: SearchConfig['where'];
  whereLanguage: SearchConfig['whereLanguage'];
  /** The source to search. Defaults to the searched one. */
  source?: Pick<TSource, 'id'>;
  searchedConfig: Pick<SearchConfig, 'select' | 'where' | 'filters'>;
  searchedSourceId: string | undefined;
  searchedTimeRange: [Date, Date];
  liveInterval: number;
}) {
  const qParams = new URLSearchParams({
    whereLanguage: whereLanguage || 'sql',
    from: searchedTimeRange[0].getTime().toString(),
    to: searchedTimeRange[1].getTime().toString(),
    isLive: 'false',
    liveInterval: liveInterval.toString(),
  });

  // When generating a search based on a different source,
  // filters and select for the current source are not preserved.
  if (source && source.id !== searchedSourceId) {
    qParams.append('where', where || '');
    qParams.append('source', source.id);
  } else {
    qParams.append('select', searchedConfig.select || '');
    qParams.append('where', where || searchedConfig.where || '');
    qParams.append('filters', JSON.stringify(searchedConfig.filters ?? []));
    qParams.append('source', searchedSourceId || '');
  }

  return `/search?${qParams.toString()}`;
}

function joinConditions(conditions: string[]) {
  return conditions.length > 1
    ? conditions.map(c => `(${c})`).join(' AND ')
    : (conditions[0] ?? '');
}

/**
 * A chart explorer URL for `aggFn(valueExpression)` grouped by `groupBy` over
 * the searched time range, as the row side panel's chart actions use.
 *
 * Returned without `router.basePath` — `router.push` prepends it.
 */
export function buildChartUrl({
  aggFn,
  valueExpression,
  groupBy,
  source,
  condition,
  searchedConfig,
  searchedSourceId,
  searchedTimeRange,
}: {
  aggFn: AggregateFunction;
  valueExpression: string;
  groupBy: string[];
  /** The source to chart. Defaults to the searched one. */
  source?: Pick<TSource, 'id'>;
  /** A SQL condition the charted rows must also match, on any source. */
  condition?: string;
  searchedConfig: Pick<SearchConfig, 'where' | 'whereLanguage' | 'filters'>;
  searchedSourceId: string | undefined;
  searchedTimeRange: [Date, Date];
}) {
  // As in buildSearchUrl, the where clause and filters only carry over to a
  // chart on the searched source. They go on the series condition, which the
  // editor shows for a series chart; it hides the chart-level `where`, and the
  // chart explorer doesn't apply `filters` at all. One condition can't mix
  // Lucene and SQL, so conditions in the other language than the where clause
  // fall back to the chart-level `where`.
  const conditions: Record<'lucene' | 'sql', string[]> = {
    lucene: [],
    sql: [],
  };
  const isSearchedSource = source == null || source.id === searchedSourceId;
  const whereLanguage =
    isSearchedSource && searchedConfig.whereLanguage === 'sql'
      ? 'sql'
      : 'lucene';
  if (isSearchedSource) {
    if (searchedConfig.where) {
      conditions[whereLanguage].push(searchedConfig.where);
    }
    for (const filter of searchedConfig.filters ?? []) {
      if (filter.type === 'sql_ast') {
        conditions.sql.push(
          `${filter.left} ${filter.operator} ${filter.right}`,
        );
      } else if (filter.condition.trim()) {
        conditions[filter.type].push(filter.condition);
      }
    }
  }
  if (condition) {
    conditions.sql.push(condition);
  }
  const otherLanguage = whereLanguage === 'sql' ? 'lucene' : 'sql';
  const seriesLanguage =
    conditions[whereLanguage].length === 0 &&
    conditions[otherLanguage].length > 0
      ? otherLanguage
      : whereLanguage;
  const chartLanguage = seriesLanguage === 'sql' ? 'lucene' : 'sql';

  const config: BuilderSavedChartConfig = {
    ...DEFAULT_CHART_CONFIG,
    source: source?.id ?? searchedSourceId ?? '',
    select: [
      {
        aggFn,
        aggCondition: joinConditions(conditions[seriesLanguage]),
        aggConditionLanguage: seriesLanguage,
        valueExpression,
      },
    ],
    groupBy: groupBy.join(', '),
  };
  if (conditions[chartLanguage].length > 0) {
    config.where = joinConditions(conditions[chartLanguage]);
    config.whereLanguage = chartLanguage;
  }

  // `config` carries its parser's own encoding layer under the query
  // string's, matching what the chart explorer writes back (see
  // parseAsJsonEncoded).
  const qParams = new URLSearchParams({
    config: encodeJsonUrlParamValue(config),
    from: searchedTimeRange[0].getTime().toString(),
    to: searchedTimeRange[1].getTime().toString(),
  });

  return `/chart?${qParams.toString()}`;
}
