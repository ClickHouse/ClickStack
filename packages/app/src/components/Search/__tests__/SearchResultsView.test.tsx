import React from 'react';
import { SourceKind } from '@hyperdx/common-utils/dist/types';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fromPartial } from '@total-typescript/shoehorn';

import {
  chartConfig,
  chartViewProps,
} from '@/components/Search/__fixtures__/searchViewFixtures';
import { buildTraceHeatmapConfig } from '@/components/Search/searchChartConfigs';
import { SearchResultsView } from '@/components/Search/SearchResultsView';

jest.mock('@/components/DBSqlRowTableWithSidebar', () => ({
  __esModule: true,
  default: ({
    sourceId,
    toolbarLeading,
  }: {
    sourceId: string;
    toolbarLeading: React.ReactNode;
  }) => (
    <div data-testid="results-table" data-source={sourceId}>
      {toolbarLeading}
    </div>
  ),
}));
jest.mock('@/components/Search/SearchStatsBar', () => ({
  SearchStatsBar: ({
    groupBy,
    actions,
  }: {
    groupBy: React.ReactNode;
    actions: React.ReactNode;
  }) => (
    <div data-testid="stats-bar">
      {groupBy}
      {actions}
    </div>
  ),
}));
jest.mock('@/components/Search/SearchHistogram', () => ({
  SearchHistogram: () => <div data-testid="histogram" />,
}));
jest.mock('@/components/Search/TraceRedMetricsChart', () => ({
  ...jest.requireActual('@/components/Search/TraceRedMetricsChart'),
  TraceRedMetricsChart: ({ mode }: { mode: string }) => (
    <div data-testid="trace-chart">{mode}</div>
  ),
}));
jest.mock('@/components/Search/SearchQueryErrorPanel', () => ({
  SearchQueryErrorPanel: ({ queryError }: { queryError: Error }) => (
    <div data-testid="error-panel">{queryError.message}</div>
  ),
}));

type Props = React.ComponentProps<typeof SearchResultsView>;

const traceSource = fromPartial<NonNullable<Props['traceChartsSource']>>({
  id: 'traces',
  kind: SourceKind.Trace,
});
const heatmapConfig = buildTraceHeatmapConfig({
  chartConfig,
  aliasWith: undefined,
  dateRange: [new Date(1000), new Date(2000)],
});

function renderView(overrides: Partial<Props> = {}) {
  const onTraceChartModeChange = jest.fn();
  const onResumeLiveTail = jest.fn();
  renderWithMantine(
    <SearchResultsView
      {...chartViewProps()}
      tableConfig={fromPartial<NonNullable<Props['tableConfig']>>(chartConfig)}
      clauseEditors={<div data-testid="clause-editors" />}
      traceChartsSource={null}
      traceChartMode="red"
      onTraceChartModeChange={onTraceChartModeChange}
      traceHeatmapChartConfig={undefined}
      isHeatmapChartVisible={false}
      shouldShowLiveModeHint={false}
      onResumeLiveTail={onResumeLiveTail}
      queryError={null}
      whereSuggestions={null}
      onAcceptSuggestion={jest.fn()}
      denoiseResults={false}
      {...overrides}
    />,
  );
  return { onTraceChartModeChange, onResumeLiveTail };
}

describe('SearchResultsView', () => {
  it('shows the stats, the histogram, and the table with the clause editors', () => {
    renderView();

    expect(screen.getByTestId('stats-bar')).toHaveTextContent(
      'Group by control',
    );
    expect(screen.getByTestId('histogram')).toBeInTheDocument();
    expect(screen.getByTestId('results-table')).toHaveAttribute(
      'data-source',
      'logs',
    );
    expect(
      screen
        .getByTestId('results-table')
        .contains(screen.getByTestId('clause-editors')),
    ).toBe(true);
    expect(screen.queryByTestId('error-panel')).not.toBeInTheDocument();
  });

  it('shows the error in place of the chart and table, keeping the clause editors', () => {
    renderView({
      ...chartViewProps({ hasQueryError: true }),
      queryError: new Error('Unknown identifier'),
    });

    expect(screen.getByTestId('error-panel')).toHaveTextContent(
      'Unknown identifier',
    );
    expect(screen.getByTestId('clause-editors')).toBeInTheDocument();
    expect(screen.getByTestId('stats-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('histogram')).not.toBeInTheDocument();
    expect(screen.queryByTestId('results-table')).not.toBeInTheDocument();
  });

  it('has no stats or chart until the histogram config exists', () => {
    renderView(
      chartViewProps({
        histogramTimeChartConfig: undefined,
        totalCountConfig: undefined,
      }),
    );

    expect(screen.queryByTestId('stats-bar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('histogram')).not.toBeInTheDocument();
    expect(screen.getByTestId('results-table')).toBeInTheDocument();
  });

  it('has no table until the source and its query are known', () => {
    renderView(chartViewProps({ sourceId: undefined }));

    expect(screen.queryByTestId('results-table')).not.toBeInTheDocument();
  });

  it('offers to resume live tail only when it was left', async () => {
    const { onResumeLiveTail } = renderView({ shouldShowLiveModeHint: true });

    await userEvent.click(
      screen.getByRole('button', { name: 'Resume live tail' }),
    );
    expect(onResumeLiveTail).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['live tail is on', { shouldShowLiveModeHint: false }],
    ['results are denoised', { denoiseResults: true }],
    ['the heatmap is showing', { isHeatmapChartVisible: true }],
  ])('does not offer to resume live tail when %s', (_label, overrides) => {
    renderView({ shouldShowLiveModeHint: true, ...overrides });

    expect(
      screen.queryByRole('button', { name: 'Resume live tail' }),
    ).not.toBeInTheDocument();
  });

  it('charts RED metrics for a trace source and switches to the heatmap', async () => {
    const { onTraceChartModeChange } = renderView({
      traceChartsSource: traceSource,
      traceHeatmapChartConfig: heatmapConfig,
    });

    expect(screen.getByTestId('trace-chart')).toHaveTextContent('red');
    expect(screen.queryByTestId('histogram')).not.toBeInTheDocument();

    await userEvent.click(screen.getByText('Heatmap'));
    expect(onTraceChartModeChange).toHaveBeenCalledWith('heatmap');
  });

  // RED is the default, so picking it clears the URL param.
  it('reports RED as null and hides the group by under the heatmap', async () => {
    const { onTraceChartModeChange } = renderView({
      traceChartsSource: traceSource,
      traceHeatmapChartConfig: heatmapConfig,
      traceChartMode: 'heatmap',
      isHeatmapChartVisible: true,
    });

    expect(screen.getByTestId('stats-bar')).not.toHaveTextContent(
      'Group by control',
    );
    await userEvent.click(screen.getByText('RED'));
    expect(onTraceChartModeChange).toHaveBeenCalledWith(null);
  });
});
