import { Box } from '@mantine/core';

import { DBTimeChart } from '@/components/DBTimeChart';

import { SearchChartViewProps } from './searchViewTypes';
import { QUERY_KEY_PREFIX } from './utils';

import searchPageStyles from '@styles/SearchPage.module.scss';

type SearchHistogramProps = Pick<
  SearchChartViewProps,
  | 'sourceId'
  | 'isCustomGroupBy'
  | 'isReady'
  | 'isCompact'
  | 'onTimeRangeSelect'
  | 'onFocusSeries'
> & {
  config: NonNullable<SearchChartViewProps['histogramTimeChartConfig']>;
  enableParallelQueries?: boolean;
};

/** The count-over-time chart above the search results. */
export function SearchHistogram({
  config,
  sourceId,
  isCustomGroupBy,
  isReady,
  isCompact,
  onTimeRangeSelect,
  onFocusSeries,
  enableParallelQueries,
}: SearchHistogramProps) {
  return (
    <Box
      className={
        isCompact
          ? `${searchPageStyles.timeChartContainer} ${searchPageStyles.timeChartContainerCompact}`
          : searchPageStyles.timeChartContainer
      }
      mih="0"
    >
      <DBTimeChart
        sourceId={sourceId}
        // The default severity/status grouping reads without a legend.
        showLegend={isCustomGroupBy}
        config={config}
        enabled={isReady}
        showDisplaySwitcher={false}
        showMVOptimizationIndicator={false}
        showDateRangeIndicator={false}
        queryKeyPrefix={QUERY_KEY_PREFIX}
        onTimeRangeSelect={onTimeRangeSelect}
        onFocusSeries={onFocusSeries}
        enableParallelQueries={enableParallelQueries}
      />
    </Box>
  );
}
