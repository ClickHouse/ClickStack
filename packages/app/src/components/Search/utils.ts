import { SourceKind, TSource } from '@hyperdx/common-utils/dist/types';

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
