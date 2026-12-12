import { useCallback, useEffect, useState } from 'react';
import { parseAsInteger, useQueryState } from 'nuqs';

import { getPresetWindow } from '@/components/SavedSearches/savedSearchTimeRange';
import { getRelativeTimeOptionLabel } from '@/components/TimePicker/utils';
import { parseRelativeTimeQuery } from '@/timeQuery';

import { useLiveUpdate } from './useLiveUpdate';
import { SearchTimeInput } from './useSearchTimeInput';

const DEFAULT_REFRESH_FREQUENCY = 10000;

/**
 * Live tail on the search page: the refresh timer, and the handlers that
 * enter or leave live tail when the user picks a time range or starts
 * working with the results.
 */
export function useSearchLiveTail({
  isLive,
  setIsLive,
  interval,
  setInterval,
  isReady,
  searchedSourceId,
  pause,
  onSearch,
  onTimeRangeSelect,
  setAppliedTimeInput,
  setWindowPreset,
}: {
  isLive: boolean;
  setIsLive: (isLive: boolean) => unknown;
  /** How far back live tail looks, in ms. */
  interval: number;
  setInterval: (interval: number) => unknown;
  isReady: boolean;
  searchedSourceId: string | null | undefined;
  /** Hold the refresh timer, e.g. while a query is still running. */
  pause: boolean;
} & Pick<
  SearchTimeInput,
  'onSearch' | 'onTimeRangeSelect' | 'setAppliedTimeInput' | 'setWindowPreset'
>) {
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
  }, [updateRelativeTimeInputValue, searchedSourceId, isReady]);

  useLiveUpdate({
    isLive,
    interval,
    refreshFrequency,
    onTimeRangeSelect,
    pause,
  });

  // This ensures we only render this conditionally on the client
  // otherwise we get SSR hydration issues
  const [shouldShowLiveModeHint, setShouldShowLiveModeHint] = useState(false);
  useEffect(() => {
    setShouldShowLiveModeHint(isLive === false);
  }, [isLive]);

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

  const handleTimeRangeSelect = useCallback(
    (d1: Date, d2: Date) => {
      onTimeRangeSelect(d1, d2);
      setIsLive(false);
    },
    [onTimeRangeSelect, setIsLive],
  );

  const onTimePickerSearch = useCallback(
    (range: string) => {
      setIsLive(false);
      setWindowPreset(
        getPresetWindow(range, performance.timeOrigin + performance.now()),
      );
      onSearch(range);
    },
    [setIsLive, setWindowPreset, onSearch],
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

  return {
    refreshFrequency,
    setRefreshFrequency,
    shouldShowLiveModeHint,
    collapseAllRows,
    handleResumeLiveTail,
    handleTimeRangeSelect,
    onTableScroll,
    onSidebarOpen,
    onSelectedRowsChange,
    onExpandedRowsChange,
    onTimePickerSearch,
    onTimePickerRelativeSearch,
  };
}
