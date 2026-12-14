import { act, renderHook } from '@testing-library/react';

import { useSearchLiveTail } from '@/components/Search/useSearchLiveTail';

const mockUseLiveUpdate = jest.fn();
jest.mock('@/components/Search/useLiveUpdate', () => ({
  useLiveUpdate: (options: unknown) => mockUseLiveUpdate(options),
}));

const mockSetRefreshFrequency = jest.fn();
jest.mock('nuqs', () => ({
  parseAsInteger: { withDefault: (value: number) => value },
  useQueryState: (_key: string, defaultValue: number) => [
    defaultValue,
    mockSetRefreshFrequency,
  ],
}));

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

type Props = { isLive: boolean; isReady: boolean; pause: boolean };

function renderLiveTail(overrides: Partial<Props> = {}) {
  const callbacks = {
    setIsLive: jest.fn(),
    setInterval: jest.fn(),
    onSearch: jest.fn(),
    onTimeRangeSelect: jest.fn(),
    setAppliedTimeInput: jest.fn(),
    setWindowPreset: jest.fn(),
  };
  const hook = renderHook(
    (props: Props) =>
      useSearchLiveTail({
        ...props,
        ...callbacks,
        interval: FIFTEEN_MINUTES,
        searchedSourceId: 'logs',
      }),
    {
      initialProps: { isLive: true, isReady: true, pause: false, ...overrides },
    },
  );
  return { ...hook, ...callbacks };
}

describe('useSearchLiveTail', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('runs the refresh timer with the default frequency and the pause flag', () => {
    renderLiveTail({ pause: true });

    expect(mockUseLiveUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        isLive: true,
        interval: FIFTEEN_MINUTES,
        refreshFrequency: 10000,
        pause: true,
      }),
    );
  });

  it('labels the time input with the live window once the page is ready', () => {
    const { setAppliedTimeInput, rerender } = renderLiveTail({
      isReady: false,
    });
    expect(setAppliedTimeInput).not.toHaveBeenCalled();

    rerender({ isLive: true, isReady: true, pause: false });
    expect(setAppliedTimeInput).toHaveBeenCalledWith('Live Tail');
  });

  it('does not relabel the time input outside live tail', () => {
    const { setAppliedTimeInput } = renderLiveTail({ isLive: false });

    expect(setAppliedTimeInput).not.toHaveBeenCalled();
  });

  it('offers a way back once live tail is off', () => {
    const { result, rerender } = renderLiveTail();
    expect(result.current.shouldShowLiveModeHint).toBe(false);

    rerender({ isLive: false, isReady: true, pause: false });
    expect(result.current.shouldShowLiveModeHint).toBe(true);
  });

  it('leaves live tail when the user starts working with the results', () => {
    const { result, setIsLive } = renderLiveTail();

    result.current.onTableScroll(10);
    result.current.onSelectedRowsChange(false);
    result.current.onExpandedRowsChange(false);
    expect(setIsLive).not.toHaveBeenCalled();

    result.current.onTableScroll(17);
    result.current.onSelectedRowsChange(true);
    result.current.onExpandedRowsChange(true);
    result.current.onSidebarOpen();
    expect(setIsLive.mock.calls).toEqual([[false], [false], [false], [false]]);
  });

  it('does not write live tail off again when it is already off', () => {
    const { result, setIsLive } = renderLiveTail({ isLive: false });

    result.current.onTableScroll(100);
    result.current.onSelectedRowsChange(true);
    result.current.onExpandedRowsChange(true);

    expect(setIsLive).not.toHaveBeenCalled();
  });

  it('resumes live tail and collapses expanded rows for a moment', () => {
    jest.useFakeTimers();
    const { result, setIsLive, setAppliedTimeInput } = renderLiveTail({
      isLive: false,
    });

    act(() => result.current.handleResumeLiveTail());
    expect(setIsLive).toHaveBeenCalledWith(true);
    expect(setAppliedTimeInput).toHaveBeenCalledWith('Live Tail');
    expect(result.current.collapseAllRows).toBe(true);

    act(() => jest.advanceTimersByTime(100));
    expect(result.current.collapseAllRows).toBe(false);
    jest.useRealTimers();
  });

  it('leaves live tail when a range is dragged on the chart', () => {
    const { result, setIsLive, onTimeRangeSelect } = renderLiveTail();
    const start = new Date(1000);
    const end = new Date(2000);

    result.current.handleTimeRangeSelect(start, end);

    expect(onTimeRangeSelect).toHaveBeenCalledWith(start, end);
    expect(setIsLive).toHaveBeenCalledWith(false);
  });

  it('searches a typed range outside live tail and records its preset', () => {
    const { result, setIsLive, onSearch, setWindowPreset } = renderLiveTail();

    result.current.onTimePickerSearch('Last 1 days');

    expect(setIsLive).toHaveBeenCalledWith(false);
    expect(onSearch).toHaveBeenCalledWith('Last 1 days');
    expect(setWindowPreset).toHaveBeenCalledTimes(1);
  });

  it('enters live tail with the picked relative window', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2024-04-01T00:00:00.000Z'));
    const { result, setIsLive, setInterval, onTimeRangeSelect } =
      renderLiveTail({ isLive: false });

    result.current.onTimePickerRelativeSearch(ONE_HOUR);

    expect(setIsLive).toHaveBeenCalledWith(true);
    expect(setInterval).toHaveBeenCalledWith(ONE_HOUR);
    const [start, end, label] = onTimeRangeSelect.mock.calls[0];
    expect(end.getTime() - start.getTime()).toBe(ONE_HOUR);
    expect(label).toBeNull();
    jest.useRealTimers();
  });
});
