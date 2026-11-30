import { SavedChartConfig } from '@hyperdx/common-utils/dist/types';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DEFAULT_CHART_CONFIG } from '@/ChartUtils';
import { ChartAssistantPopover } from '@/components/ChartAssistant/ChartAssistant';

const mockMutate = jest.fn();
jest.mock('@/hooks/ai', () => ({
  useChartAssistant: () => ({ mutate: mockMutate, isPending: false }),
}));

jest.mock('@/components/SourceSelect', () => ({
  SourceSelectControlled: () => <div data-testid="source-selector" />,
}));

const mockNotificationShow = jest.fn();
jest.mock('@mantine/notifications', () => ({
  notifications: {
    show: (...args: unknown[]) => mockNotificationShow(...args),
    update: jest.fn(),
  },
}));

const previousConfig: SavedChartConfig = {
  ...DEFAULT_CHART_CONFIG,
  source: 'previous-source',
  where: 'service:api',
};
const previousRange: [Date, Date] = [
  new Date('2026-11-27T00:00:00Z'),
  new Date('2026-11-27T01:00:00Z'),
];
const generatedResponse = {
  ...DEFAULT_CHART_CONFIG,
  source: 'generated-source',
  where: 'generated',
  dateRange: ['2026-11-26T00:00:00Z', '2026-11-26T06:00:00Z'],
};

// jsdom has no layout, so the popover dropdown stays `display: none`; query
// hidden elements.
function renderPanel() {
  const setConfig = jest.fn();
  const onTimeRangeSelect = jest.fn();
  const onOpenChange = jest.fn();
  renderWithMantine(
    <ChartAssistantPopover
      currentConfig={previousConfig}
      searchedTimeRange={previousRange}
      setConfig={setConfig}
      onTimeRangeSelect={onTimeRangeSelect}
      submitRef={{ current: undefined }}
      opened
      onOpenChange={onOpenChange}
    />,
  );
  return { setConfig, onTimeRangeSelect, onOpenChange };
}

describe('ChartAssistantPopover', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('replaces the chart on success and offers an undo that restores it', async () => {
    const user = userEvent.setup();
    const { setConfig, onTimeRangeSelect, onOpenChange } = renderPanel();

    await user.type(
      screen.getByTestId('save-search-name-input'),
      'errors by service',
    );
    await user.click(
      screen.getByRole('button', { name: 'Generate', hidden: true }),
    );

    const [input, options] = mockMutate.mock.calls[0];
    expect(input).toEqual({ sourceId: '', text: 'errors by service' });

    options.onSuccess(generatedResponse);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(setConfig).toHaveBeenCalledWith({ ...generatedResponse, where: '' });
    expect(onTimeRangeSelect).toHaveBeenCalledWith(
      new Date('2026-11-26T00:00:00Z'),
      new Date('2026-11-26T06:00:00Z'),
    );

    const [{ message }] = mockNotificationShow.mock.calls[0];
    renderWithMantine(<>{message}</>);
    setConfig.mockClear();
    onTimeRangeSelect.mockClear();

    await user.click(screen.getByRole('button', { name: 'Undo' }));

    expect(setConfig).toHaveBeenCalledWith(previousConfig);
    expect(onTimeRangeSelect).toHaveBeenCalledWith(...previousRange);
  });

  it('does not submit an empty prompt', async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(
      screen.getByRole('button', { name: 'Generate', hidden: true }),
    );

    await waitFor(() => expect(mockMutate).not.toHaveBeenCalled());
  });
});
