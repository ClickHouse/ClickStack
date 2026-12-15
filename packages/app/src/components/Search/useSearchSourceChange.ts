import { useEffect, useRef } from 'react';
import { UseFormSetValue } from 'react-hook-form';
import { ColumnMeta } from '@hyperdx/common-utils/dist/clickhouse';
import {
  SavedSearchListApiResponse,
  TSource,
} from '@hyperdx/common-utils/dist/types';
import { notifications } from '@mantine/notifications';

import {
  retainGroupByByColumns,
  SearchGroupByParam,
} from '@/components/SearchGroupBy/searchGroupBy';
import { useStableCallback } from '@/hooks/useStableCallback';

import { SearchConfigFromSchema } from './searchConfigSchema';
import { SetSearchedConfig } from './useSearchUrlConfig';
import {
  formatDroppedFiltersMessage,
  formatDroppedGroupByMessage,
} from './utils';

/**
 * Reacts to the form's source changing. A source the user picked resets the
 * SELECT and ORDER BY, runs the search, and, once the new source's columns
 * load, drops the filters and group by that don't apply to it. A source the
 * form is only catching up to (from the URL or a saved search) changes
 * nothing else.
 */
export function useSearchSourceChange({
  watchedSource,
  watchedSourceColumns,
  searchedSource,
  rawSearchedConfig,
  savedSearch,
  savedSearchId,
  inputSourceObjs,
  setValue,
  setSearchedConfig,
  setLastSelectedSourceId,
  debouncedCatchUpSubmit,
  armTraceChartModeReset,
  disarmTraceChartModeReset,
  searchFilters,
  groupByParam,
  setGroupByParam,
}: {
  /** The source in the form. */
  watchedSource: string | undefined;
  /** Its columns, once loaded. */
  watchedSourceColumns: ColumnMeta[] | undefined;
  /** The source the URL's search runs on. */
  searchedSource: Pick<TSource, 'id'> | undefined;
  /** The URL params as written, where `source` may be a source name. */
  rawSearchedConfig: { source: string | null };
  savedSearch:
    | Pick<SavedSearchListApiResponse, 'source' | 'select' | 'orderBy'>
    | undefined;
  /** The saved search in the route, or null for an ad-hoc search. */
  savedSearchId: string | null;
  inputSourceObjs: Pick<TSource, 'id'>[] | undefined;
  setValue: UseFormSetValue<SearchConfigFromSchema>;
  setSearchedConfig: SetSearchedConfig;
  setLastSelectedSourceId: (sourceId: string) => void;
  /** Run the search, debounced, without counting it as a user search. */
  debouncedCatchUpSubmit: () => void;
  armTraceChartModeReset: (sourceId: string | null) => void;
  disarmTraceChartModeReset: () => void;
  searchFilters: {
    /** Keeps the filters on these columns and returns the ones it dropped. */
    retainFiltersByColumns: (columns: Set<string>) => unknown[];
  };
  groupByParam: SearchGroupByParam;
  setGroupByParam: (groupBy: string | null) => unknown;
}) {
  const prevSourceRef = useRef(watchedSource);
  // Set when the user switches sources via the dropdown. The follow-up
  // effect waits for the new source's columns to load and then drops any
  // sidebar filters that don't apply to the new schema.
  const pendingFilterReconcileRef = useRef<string | null>(null);
  // Same, for the histogram group by. Also set when a saved search switches the
  // source, since the group by isn't part of the saved search.
  const pendingGroupByReconcileRef = useRef<string | null>(null);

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
}
