import { useForm } from 'react-hook-form';
import { act, renderHook, waitFor } from '@testing-library/react';

import type { SearchConfigFromSchema } from '@/components/Search/searchConfigSchema';
import { useSearchSubmit } from '@/components/Search/useSearchSubmit';

const mockCompleteOnboardingTask = jest.fn();
let mockCompletedTasks: string[] = [];
let mockUserId: string | undefined = '65f1a2b3c4d5e6f7a8b9c0d1';
jest.mock('@/api', () => ({
  __esModule: true,
  default: {
    useMe: () => ({
      data: {
        id: mockUserId,
        onboardingData: { completedTasks: mockCompletedTasks },
      },
    }),
  },
  useCompleteOnboardingTask: () => ({ mutate: mockCompleteOnboardingTask }),
}));
jest.mock('@/config', () => ({
  ...jest.requireActual('@/config'),
  IS_LOCAL_MODE: false,
}));

const formValues: SearchConfigFromSchema = {
  select: 'Timestamp, Body',
  source: 'logs',
  where: 'level:error',
  whereLanguage: 'lucene',
  orderBy: 'Timestamp DESC',
  filters: [],
};

function renderSubmit(
  values: Partial<SearchConfigFromSchema> = {},
  draftPatternColumn = '',
) {
  const callbacks = {
    setSearchedConfig: jest.fn(),
    onSearch: jest.fn(),
    setPatternColumn: jest.fn(),
    clearQueryErrors: jest.fn(),
  };
  const hook = renderHook(() => {
    const { handleSubmit, setValue, getValues, formState } =
      useForm<SearchConfigFromSchema>({
        defaultValues: { ...formValues, ...values },
      });
    return {
      getValues,
      isSubmitting: formState.isSubmitting,
      ...useSearchSubmit({
        handleSubmit,
        setValue,
        displayedTimeInputValue: 'Past 1h',
        draftPatternColumn,
        ...callbacks,
      }),
    };
  });
  return { ...hook, ...callbacks };
}

describe('useSearchSubmit', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCompletedTasks = [];
    mockUserId = '65f1a2b3c4d5e6f7a8b9c0d1';
  });

  it('writes the form to the URL and resolves the time input', async () => {
    const { result, setSearchedConfig, onSearch, clearQueryErrors } =
      renderSubmit();

    act(() => result.current.onSubmit());

    expect(onSearch).toHaveBeenCalledWith('Past 1h');
    expect(clearQueryErrors).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(setSearchedConfig).toHaveBeenCalledWith(formValues),
    );
  });

  it('keeps the searched time range when asked not to resolve it', async () => {
    const { result, setSearchedConfig, onSearch } = renderSubmit();

    act(() => result.current.onSubmit({ resolveTimeRange: false }));

    await waitFor(() => expect(setSearchedConfig).toHaveBeenCalled());
    expect(onSearch).not.toHaveBeenCalled();
  });

  it('keeps submission pending until the searched URL state is applied', async () => {
    const { result, setSearchedConfig } = renderSubmit();
    let applyConfig!: () => void;
    setSearchedConfig.mockReturnValue(
      new Promise<void>(resolve => {
        applyConfig = resolve;
      }),
    );

    act(() => result.current.onSubmit());
    await waitFor(() => expect(setSearchedConfig).toHaveBeenCalled());
    expect(result.current.isSubmitting).toBe(true);

    await act(async () => applyConfig());
    await waitFor(() => expect(result.current.isSubmitting).toBe(false));
  });

  it('applies the drafted pattern column, or clears it', async () => {
    const drafted = renderSubmit({}, 'Body');
    await act(async () => drafted.result.current.onSubmit());
    expect(drafted.setPatternColumn).toHaveBeenCalledWith('Body');

    const empty = renderSubmit({}, '');
    await act(async () => empty.result.current.onSubmit());
    expect(empty.setPatternColumn).toHaveBeenCalledWith(null);
  });

  describe('"Explore your data" onboarding task', () => {
    const submit = async (
      rendered: ReturnType<typeof renderSubmit>,
      options?: { recordExploration?: boolean },
    ) => {
      act(() => rendered.result.current.onSubmit(options));
      await waitFor(() =>
        expect(rendered.setSearchedConfig).toHaveBeenCalled(),
      );
    };

    it('completes on a user search with a where clause or filters', async () => {
      await submit(renderSubmit());

      expect(mockCompleteOnboardingTask).toHaveBeenCalledWith('advancedQuery');
    });

    it('does not complete on a search with nothing in it', async () => {
      await submit(renderSubmit({ where: '', filters: [] }));

      expect(mockCompleteOnboardingTask).not.toHaveBeenCalled();
    });

    it('does not complete on a programmatic submit', async () => {
      await submit(renderSubmit(), { recordExploration: false });

      expect(mockCompleteOnboardingTask).not.toHaveBeenCalled();
    });

    it('does not complete twice', async () => {
      mockCompletedTasks = ['advancedQuery'];
      await submit(renderSubmit());

      expect(mockCompleteOnboardingTask).not.toHaveBeenCalled();
    });
  });

  describe('debounced submits', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const flush = async () => {
      await act(async () => {
        jest.advanceTimersByTime(1000);
        await Promise.resolve();
      });
    };

    it('applies filters to the form and runs the search after a pause', async () => {
      const { result, setSearchedConfig } = renderSubmit();
      const filters = [
        { type: 'sql' as const, condition: "ServiceName = 'api'" },
      ];

      act(() => result.current.handleSetFilters(filters));
      expect(result.current.getValues('filters')).toEqual(filters);
      expect(setSearchedConfig).not.toHaveBeenCalled();

      await flush();
      await waitFor(() =>
        expect(setSearchedConfig).toHaveBeenCalledWith({
          ...formValues,
          filters,
        }),
      );
    });

    it('runs a catch-up submit without counting it as a user search', async () => {
      const { result, setSearchedConfig } = renderSubmit();

      act(() => result.current.debouncedCatchUpSubmit());
      await flush();

      await waitFor(() => expect(setSearchedConfig).toHaveBeenCalledTimes(1));
      expect(mockCompleteOnboardingTask).not.toHaveBeenCalled();
    });

    // One debouncer, so a catch-up and a filter apply in the same window run
    // one search, and the last call decides whether it counts as exploration.
    it('collapses a catch-up and a filter apply into one search', async () => {
      const { result, setSearchedConfig } = renderSubmit();

      act(() => {
        result.current.debouncedCatchUpSubmit();
        result.current.handleSetFilters([]);
      });
      await flush();

      await waitFor(() => expect(setSearchedConfig).toHaveBeenCalledTimes(1));
      expect(mockCompleteOnboardingTask).toHaveBeenCalledWith('advancedQuery');
    });
  });
});
