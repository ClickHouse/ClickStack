import { act, renderHook } from '@testing-library/react';

import { useLiveUpdate } from '@/components/Search/useLiveUpdate';

let mockVisibility: 'visible' | 'hidden' = 'visible';
jest.mock('@mantine/hooks', () => ({
  ...jest.requireActual('@mantine/hooks'),
  useDocumentVisibility: () => mockVisibility,
}));

const NOW = new Date('2024-04-01T00:00:00.000Z');
const INTERVAL = 15 * 60 * 1000;
const REFRESH = 4000;

type Props = { isLive: boolean; pause: boolean };

const tick = (ms: number) => act(() => jest.advanceTimersByTime(ms));

function renderLiveUpdate(initialProps: Props) {
  const onTimeRangeSelect = jest.fn();
  const hook = renderHook(
    ({ isLive, pause }: Props) =>
      useLiveUpdate({
        isLive,
        pause,
        interval: INTERVAL,
        refreshFrequency: REFRESH,
        onTimeRangeSelect,
      }),
    { initialProps },
  );
  return { ...hook, onTimeRangeSelect };
}

describe('useLiveUpdate', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    mockVisibility = 'visible';
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('selects the trailing window on every tick while live', () => {
    const { onTimeRangeSelect } = renderLiveUpdate({
      isLive: true,
      pause: false,
    });

    tick(REFRESH);
    expect(onTimeRangeSelect).toHaveBeenCalledTimes(1);
    expect(onTimeRangeSelect).toHaveBeenCalledWith(
      new Date(NOW.getTime() + REFRESH - INTERVAL),
      new Date(NOW.getTime() + REFRESH),
      null,
    );

    tick(REFRESH);
    expect(onTimeRangeSelect).toHaveBeenCalledTimes(2);
  });

  it('does not tick when live tail is off', () => {
    const { onTimeRangeSelect } = renderLiveUpdate({
      isLive: false,
      pause: false,
    });

    tick(REFRESH * 3);
    expect(onTimeRangeSelect).not.toHaveBeenCalled();
  });

  it('holds ticks while paused and resumes after', () => {
    const { onTimeRangeSelect, rerender } = renderLiveUpdate({
      isLive: true,
      pause: true,
    });

    tick(REFRESH * 3);
    expect(onTimeRangeSelect).not.toHaveBeenCalled();

    rerender({ isLive: true, pause: false });
    tick(REFRESH);
    expect(onTimeRangeSelect).toHaveBeenCalledTimes(1);
  });

  it('stops ticking when live tail is turned off', () => {
    const { onTimeRangeSelect, rerender } = renderLiveUpdate({
      isLive: true,
      pause: false,
    });

    rerender({ isLive: false, pause: false });
    tick(REFRESH * 3);
    expect(onTimeRangeSelect).not.toHaveBeenCalled();
  });

  it('skips ticks on a hidden tab, then refreshes once when it is shown', () => {
    mockVisibility = 'hidden';
    const { onTimeRangeSelect, rerender } = renderLiveUpdate({
      isLive: true,
      pause: false,
    });

    tick(REFRESH * 3);
    expect(onTimeRangeSelect).not.toHaveBeenCalled();

    mockVisibility = 'visible';
    rerender({ isLive: true, pause: false });
    expect(onTimeRangeSelect).toHaveBeenCalledTimes(1);
  });
});
