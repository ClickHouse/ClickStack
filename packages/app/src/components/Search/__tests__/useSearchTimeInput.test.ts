import { act, renderHook } from '@testing-library/react';

import { useSearchTimeInput } from '@/components/Search/useSearchTimeInput';

const mockUseNewTimeQuery = jest.fn();
jest.mock('@/timeQuery', () => ({
  useDefaultTimeRange: () => [new Date(0), new Date(1)],
  useNewTimeQuery: (options: unknown) => mockUseNewTimeQuery(options),
}));

describe('useSearchTimeInput', () => {
  beforeEach(() => {
    mockUseNewTimeQuery.mockReset();
    mockUseNewTimeQuery.mockReturnValue({
      isReady: true,
      searchedTimeRange: [new Date(1000), new Date(2000)],
      onSearch: jest.fn(),
      onTimeRangeSelect: jest.fn(),
    });
  });

  it('starts on Live Tail with nothing edited', () => {
    const { result } = renderHook(() => useSearchTimeInput({ isLive: true }));

    expect(result.current.displayedTimeInputValue).toBe('Live Tail');
    expect(result.current.isTimeInputEdited).toBe(false);
    expect(result.current.windowPreset).toBeNull();
    expect(result.current.searchedTimeRange).toEqual([
      new Date(1000),
      new Date(2000),
    ]);
  });

  it('counts typing as an edit until a range is applied', () => {
    const { result } = renderHook(() => useSearchTimeInput({ isLive: true }));

    act(() => result.current.setDisplayedTimeInputValue('Past 1h'));
    expect(result.current.displayedTimeInputValue).toBe('Past 1h');
    expect(result.current.isTimeInputEdited).toBe(true);

    act(() => result.current.setAppliedTimeInput('Past 1h'));
    expect(result.current.isTimeInputEdited).toBe(false);
  });

  // The time query writes the applied range back through this setter, so the
  // input shows it without reading as a user edit.
  it('lets the time query write the applied input', () => {
    const { result } = renderHook(() => useSearchTimeInput({ isLive: false }));
    const { setDisplayedTimeInputValue } = mockUseNewTimeQuery.mock.calls[0][0];

    act(() => setDisplayedTimeInputValue('Dec 1 - Dec 2'));

    expect(result.current.displayedTimeInputValue).toBe('Dec 1 - Dec 2');
    expect(result.current.isTimeInputEdited).toBe(false);
  });

  it('only lets the time query update the input outside live tail', () => {
    renderHook(() => useSearchTimeInput({ isLive: true }));
    expect(mockUseNewTimeQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({
        showRelativeInterval: true,
        updateInput: false,
      }),
    );

    renderHook(() => useSearchTimeInput({ isLive: false }));
    expect(mockUseNewTimeQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({
        showRelativeInterval: false,
        updateInput: true,
      }),
    );
  });
});
