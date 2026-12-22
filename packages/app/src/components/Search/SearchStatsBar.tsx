import { ReactNode } from 'react';
import { Box, Group } from '@mantine/core';

import { GeneratedSqlButton } from './GeneratedSqlButton';
import { SearchNumRows } from './SearchNumRows';
import { SearchResultsCountGroup } from './SearchResultsCountGroup';
import { SearchChartViewProps } from './searchViewTypes';

import searchPageStyles from '@styles/SearchPage.module.scss';

type SearchStatsBarProps = Pick<
  SearchChartViewProps,
  | 'chartConfig'
  | 'searchedTimeRange'
  | 'isReady'
  | 'isLive'
  | 'isSearching'
  | 'searchElapsedMs'
  | 'filtersCollapsed'
  | 'onExpandFilters'
> & {
  histogramTimeChartConfig: NonNullable<
    SearchChartViewProps['histogramTimeChartConfig']
  >;
  totalCountConfig: NonNullable<SearchChartViewProps['totalCountConfig']>;
  groupBy: ReactNode;
  enableParallelQueries?: boolean;
  /** Extra controls, shown before the generated SQL button. */
  actions?: ReactNode;
};

/** Result count, rows scanned, and the generated SQL button, above the chart. */
export function SearchStatsBar({
  chartConfig,
  searchedTimeRange,
  histogramTimeChartConfig,
  totalCountConfig,
  isReady,
  isLive,
  isSearching,
  searchElapsedMs,
  filtersCollapsed,
  onExpandFilters,
  groupBy,
  enableParallelQueries,
  actions,
}: SearchStatsBarProps) {
  const config = { ...chartConfig, dateRange: searchedTimeRange };
  const generatedSqlButton = (
    <GeneratedSqlButton
      config={config}
      sqlConfig={histogramTimeChartConfig ?? undefined}
      enabled={isReady}
    />
  );

  return (
    <Box className={searchPageStyles.searchStatsContainer}>
      <Group justify="space-between" align="center" style={{ width: '100%' }}>
        <SearchResultsCountGroup
          isFilterSidebarCollapsed={filtersCollapsed}
          onExpandFilters={onExpandFilters}
          totalCountConfig={totalCountConfig}
          enableParallelQueries={enableParallelQueries}
          groupBy={groupBy}
          stats={
            <SearchNumRows
              config={config}
              enabled={isReady}
              searchElapsedMs={searchElapsedMs}
              isSearching={isSearching}
              isLiveTail={isLive ?? false}
            />
          }
        />
        {actions === undefined ? (
          generatedSqlButton
        ) : (
          <Group gap="sm" align="center">
            {actions}
            {generatedSqlButton}
          </Group>
        )}
      </Group>
    </Box>
  );
}
