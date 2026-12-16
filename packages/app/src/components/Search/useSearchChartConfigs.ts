import { useMemo } from 'react';
import { SearchChartConfig } from '@hyperdx/common-utils/dist/core/searchChartConfig';
import { BuilderChartConfig, TSource } from '@hyperdx/common-utils/dist/types';

import {
  isCustomSearchGroupBy,
  resolveSearchGroupBy,
  SearchGroupByParam,
} from '@/components/SearchGroupBy/searchGroupBy';

import {
  buildSearchFiltersConfig,
  buildSearchHistogramConfig,
  buildTraceHeatmapConfig,
} from './searchChartConfigs';

/** The chart configs the search page derives from the searched config. */
export function useSearchChartConfigs({
  chartConfig,
  searchedSource,
  searchedSelect,
  searchedTimeRange,
  groupByParam,
  aliasWith,
}: {
  /** Null until the source has loaded. */
  chartConfig: SearchChartConfig | null;
  searchedSource: TSource | undefined;
  searchedSelect: string | null | undefined;
  searchedTimeRange: [Date, Date];
  groupByParam: SearchGroupByParam;
  aliasWith: BuilderChartConfig['with'];
}) {
  const histogramTimeChartConfig = useMemo(
    () =>
      chartConfig == null
        ? undefined
        : buildSearchHistogramConfig({
            chartConfig,
            source: searchedSource,
            groupByParam,
            aliasWith,
            dateRange: searchedTimeRange,
            eventTableSelect: searchedSelect ?? undefined,
          }),
    [
      chartConfig,
      searchedSource,
      aliasWith,
      searchedTimeRange,
      searchedSelect,
      groupByParam,
    ],
  );

  // The default severity/status grouping reads without a legend.
  const isCustomGroupBy = isCustomSearchGroupBy(groupByParam, searchedSource);

  // A high-cardinality custom group by can exceed the count query's row limit
  // and truncate the summed total, so totals use the default grouping. Without
  // a custom group by, this is the histogram config itself so the two share one
  // query.
  const totalCountConfig = useMemo(
    () =>
      isCustomGroupBy && histogramTimeChartConfig != null
        ? {
            ...histogramTimeChartConfig,
            groupBy: resolveSearchGroupBy(null, searchedSource),
          }
        : histogramTimeChartConfig,
    [isCustomGroupBy, histogramTimeChartConfig, searchedSource],
  );

  const traceHeatmapChartConfig = useMemo(
    () =>
      chartConfig == null
        ? undefined
        : buildTraceHeatmapConfig({
            chartConfig,
            aliasWith,
            dateRange: searchedTimeRange,
          }),
    [chartConfig, searchedTimeRange, aliasWith],
  );

  const filtersChartConfig = useMemo(
    () =>
      buildSearchFiltersConfig({
        chartConfig,
        aliasWith,
        dateRange: searchedTimeRange,
      }),
    [chartConfig, searchedTimeRange, aliasWith],
  );

  return {
    histogramTimeChartConfig,
    isCustomGroupBy,
    totalCountConfig,
    traceHeatmapChartConfig,
    filtersChartConfig,
  };
}
