import { useCallback } from 'react';
import { UseFormHandleSubmit, UseFormSetValue } from 'react-hook-form';
import { Filter, isPersistableUserId } from '@hyperdx/common-utils/dist/types';
import { useDebouncedCallback } from '@mantine/hooks';

import api, { useCompleteOnboardingTask } from '@/api';
import { IS_LOCAL_MODE } from '@/config';
import { isNonTrivialSearch } from '@/OnboardingChecklist/onboardingTasks';

import { SearchConfigFromSchema } from './searchConfigSchema';
import { SetSearchedConfig } from './useSearchUrlConfig';

/**
 * Running the search: writes the form's values to the URL, which is what the
 * page queries from.
 */
export function useSearchSubmit({
  handleSubmit,
  setValue,
  setSearchedConfig,
  onSearch,
  displayedTimeInputValue,
  draftPatternColumn,
  setPatternColumn,
  clearQueryErrors,
}: {
  handleSubmit: UseFormHandleSubmit<SearchConfigFromSchema>;
  setValue: UseFormSetValue<SearchConfigFromSchema>;
  setSearchedConfig: SetSearchedConfig;
  /** Resolve the time input's text into the searched range. */
  onSearch: (timeQuery: string) => void;
  displayedTimeInputValue: string;
  draftPatternColumn: string;
  setPatternColumn: (column: string | null) => unknown;
  clearQueryErrors: () => void;
}) {
  const completeOnboardingTask = useCompleteOnboardingTask();
  const { data: me } = api.useMe();
  // A non-persistable user counts as "already explored" so the POST never fires
  // (see isPersistableUserId).
  const hasExploredData =
    !isPersistableUserId(me?.id) ||
    (me?.onboardingData?.completedTasks.includes('advancedQuery') ?? false);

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
        async ({ select, where, whereLanguage, source, filters, orderBy }) => {
          await setSearchedConfig({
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
      clearQueryErrors();
    },
    [
      handleSubmit,
      setSearchedConfig,
      displayedTimeInputValue,
      onSearch,
      clearQueryErrors,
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

  return { onSubmit, debouncedCatchUpSubmit, handleSetFilters };
}
