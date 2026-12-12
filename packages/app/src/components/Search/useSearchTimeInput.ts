import { useCallback, useState } from 'react';

import { WindowPreset } from '@/components/SavedSearches/savedSearchTimeRange';
import { useDefaultTimeRange, useNewTimeQuery } from '@/timeQuery';

/**
 * The search page's time range: the text in the time picker, and the range
 * the search runs over.
 */
export function useSearchTimeInput({ isLive }: { isLive: boolean }) {
  const defaultTimeRange = useDefaultTimeRange('Past 15m');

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

  return {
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
  };
}

export type SearchTimeInput = ReturnType<typeof useSearchTimeInput>;
