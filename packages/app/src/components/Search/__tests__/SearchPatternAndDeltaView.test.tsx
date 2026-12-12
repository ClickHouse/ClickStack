import React from 'react';
import { SourceKind, type TSource } from '@hyperdx/common-utils/dist/types';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fromPartial } from '@total-typescript/shoehorn';

import {
  chartConfig,
  chartViewProps,
} from '@/components/Search/__fixtures__/searchViewFixtures';
import { SearchDeltaView } from '@/components/Search/SearchDeltaView';
import { SearchPatternView } from '@/components/Search/SearchPatternView';

jest.mock('@/components/Search/SearchStatsBar', () => ({
  SearchStatsBar: () => <div data-testid="stats-bar" />,
}));
jest.mock('@/components/Search/SearchHistogram', () => ({
  SearchHistogram: () => <div data-testid="histogram" />,
}));
jest.mock('@/components/PatternTable', () => ({
  __esModule: true,
  default: ({
    bodyValueExpression,
    patternColumn,
  }: {
    bodyValueExpression: string;
    patternColumn: string | null;
  }) => (
    <div data-testid="pattern-table" data-body={bodyValueExpression}>
      {patternColumn}
    </div>
  ),
}));
jest.mock('@/components/Search/DBSearchHeatmapChart', () => ({
  DBSearchHeatmapChart: () => <div data-testid="delta-heatmap" />,
}));
jest.mock('@/source', () => ({
  getEventBody: (source: { bodyExpression?: string }) => source.bodyExpression,
}));

function renderPattern(
  overrides: Partial<React.ComponentProps<typeof SearchPatternView>> = {},
) {
  renderWithMantine(
    <SearchPatternView
      {...chartViewProps()}
      source={undefined}
      aliasWith={undefined}
      patternColumn="Body"
      draftPatternColumn="Body"
      onDraftPatternColumnChange={jest.fn()}
      onSubmit={jest.fn()}
      onPatternFilter={jest.fn()}
      {...overrides}
    />,
  );
}

describe('SearchPatternView', () => {
  it('shows the stats, the histogram, and the pattern table', () => {
    renderPattern();

    expect(screen.getByTestId('stats-bar')).toBeInTheDocument();
    expect(screen.getByTestId('histogram')).toBeInTheDocument();
    expect(screen.getByTestId('pattern-table')).toHaveTextContent('Body');
  });

  it('renders nothing until the histogram config exists', () => {
    renderPattern(
      chartViewProps({
        histogramTimeChartConfig: undefined,
        totalCountConfig: undefined,
      }),
    );

    expect(screen.queryByTestId('stats-bar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('pattern-table')).not.toBeInTheDocument();
  });

  it('hides the histogram on a query error but keeps the pattern table', () => {
    renderPattern(chartViewProps({ hasQueryError: true }));

    expect(screen.queryByTestId('histogram')).not.toBeInTheDocument();
    expect(screen.getByTestId('pattern-table')).toBeInTheDocument();
  });

  it('finds patterns in the source body, else the implicit column', () => {
    renderPattern();
    expect(screen.getByTestId('pattern-table')).toHaveAttribute(
      'data-body',
      'Body',
    );
  });

  it('prefers the body expression of the searched source', () => {
    renderPattern({
      source: fromPartial<TSource>({
        kind: SourceKind.Log,
        bodyExpression: 'Message',
      }),
    });

    expect(screen.getByTestId('pattern-table')).toHaveAttribute(
      'data-body',
      'Message',
    );
  });
});

describe('SearchDeltaView', () => {
  type DeltaProps = React.ComponentProps<typeof SearchDeltaView>;

  function renderDelta(overrides: Partial<DeltaProps> = {}) {
    const onExpandFilters = jest.fn();
    renderWithMantine(
      <SearchDeltaView
        chartConfig={chartConfig}
        searchedTimeRange={[new Date(1000), new Date(2000)]}
        aliasWith={undefined}
        source={fromPartial<DeltaProps['source']>({ id: 'traces' })}
        isReady
        onAddFilter={jest.fn()}
        filtersCollapsed={false}
        onExpandFilters={onExpandFilters}
        {...overrides}
      />,
    );
    return { onExpandFilters };
  }

  it('shows the heatmap', () => {
    renderDelta();

    expect(screen.getByTestId('delta-heatmap')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Show filters' }),
    ).not.toBeInTheDocument();
  });

  it('offers to show the filters while they are collapsed', async () => {
    const { onExpandFilters } = renderDelta({ filtersCollapsed: true });

    await userEvent.click(screen.getByRole('button', { name: 'Show filters' }));

    expect(onExpandFilters).toHaveBeenCalledTimes(1);
  });
});
