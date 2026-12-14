import { useEffect } from 'react';
import {
  SavedSearchListApiResponse,
  TSource,
} from '@hyperdx/common-utils/dist/types';

import {
  getSavedSearchLanding,
  WindowPreset,
} from '@/components/SavedSearches/savedSearchTimeRange';
import { getStoredLanguage } from '@/components/SearchInput/SearchWhereInput';
import { getRelativeTimeOptionLabel } from '@/components/TimePicker/utils';
import { parseRelativeTimeQuery } from '@/timeQuery';

import { SearchTimeInput } from './useSearchTimeInput';
import { SearchedConfig, SetSearchedConfig } from './useSearchUrlConfig';

type HistoryOptions = { history?: 'push' | 'replace' };

/**
 * Fills in the URL when the page lands with no search in it: the saved
 * search's query and time range on a saved search route, else the default
 * source.
 */
export function useSavedSearchLanding({
  savedSearch,
  savedSearchId,
  searchedConfig,
  rawSearchedConfig,
  setSearchedConfig,
  defaultSourceId,
  directTraceId,
  sources,
  setIsLive,
  setInterval,
  onTimeRangeSelect,
  setAppliedTimeInput,
  setWindowPreset,
}: {
  savedSearch: SavedSearchListApiResponse | undefined;
  /** The saved search in the route, or null for an ad-hoc search. */
  savedSearchId: string | null;
  searchedConfig: SearchedConfig;
  /** The URL params as written, where `source` may be a source name. */
  rawSearchedConfig: { source: string | null };
  setSearchedConfig: SetSearchedConfig;
  defaultSourceId: string;
  directTraceId: string | null;
  sources: TSource[] | undefined;
  setIsLive: (isLive: boolean, options?: HistoryOptions) => unknown;
  setInterval: (interval: number, options?: HistoryOptions) => unknown;
  setWindowPreset: (preset: WindowPreset | null) => void;
} & Pick<SearchTimeInput, 'onTimeRangeSelect' | 'setAppliedTimeInput'>) {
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
}
