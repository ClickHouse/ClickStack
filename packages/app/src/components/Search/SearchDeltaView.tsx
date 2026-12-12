import { ComponentProps } from 'react';
import { SearchChartConfig } from '@hyperdx/common-utils/dist/core/searchChartConfig';
import { BuilderChartConfig } from '@hyperdx/common-utils/dist/types';
import { Box, Flex } from '@mantine/core';

import { DBSearchHeatmapChart } from './DBSearchHeatmapChart';
import { ExpandFiltersButton } from './SearchResultsCountGroup';

import searchPageStyles from '@styles/SearchPage.module.scss';

type HeatmapChartProps = ComponentProps<typeof DBSearchHeatmapChart>;

type SearchDeltaViewProps = {
  /** The search being shown. */
  chartConfig: SearchChartConfig;
  searchedTimeRange: [Date, Date];
  aliasWith: BuilderChartConfig['with'];
  /** Event deltas only apply to trace sources. */
  source: HeatmapChartProps['source'];
  isReady: boolean;
  onAddFilter: HeatmapChartProps['onAddFilter'];
  filtersCollapsed: boolean;
  onExpandFilters: () => void;
};

/** The search page's Event Deltas mode. */
export function SearchDeltaView({
  chartConfig,
  searchedTimeRange,
  aliasWith,
  source,
  isReady,
  onAddFilter,
  filtersCollapsed,
  onExpandFilters,
}: SearchDeltaViewProps) {
  return (
    <Flex direction="column" mih="0" miw={0} flex="1">
      {filtersCollapsed && (
        <Box className={searchPageStyles.searchStatsContainer}>
          <ExpandFiltersButton onExpand={onExpandFilters} />
        </Box>
      )}
      <Box flex="1" mih="0">
        <DBSearchHeatmapChart
          chartConfig={{
            ...chartConfig,
            dateRange: searchedTimeRange,
            with: aliasWith,
          }}
          isReady={isReady}
          source={source}
          onAddFilter={onAddFilter}
        />
      </Box>
    </Flex>
  );
}
