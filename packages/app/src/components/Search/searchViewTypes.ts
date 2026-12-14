import { ReactNode } from 'react';
import { SearchChartConfig } from '@hyperdx/common-utils/dist/core/searchChartConfig';

import { SeriesGroupFilter } from '@/components/DBTimeChart';

import { SearchHistogramConfig } from './searchChartConfigs';

/** What the results and pattern views both need to draw their stats and chart. */
export type SearchChartViewProps = {
  /** The search being shown. */
  chartConfig: SearchChartConfig;
  searchedTimeRange: [Date, Date];
  histogramTimeChartConfig: SearchHistogramConfig | undefined;
  totalCountConfig: SearchHistogramConfig | undefined;
  isCustomGroupBy: boolean;
  /** The searched source's ID, when it resolved to a source. */
  sourceId: string | undefined;
  /** The Group by control for the histogram. */
  groupBySelect: ReactNode;

  isReady: boolean;
  isLive: boolean;
  isSearching: boolean;
  searchElapsedMs: number | null;
  hasQueryError: boolean;

  isCompact: boolean;
  filtersCollapsed: boolean;
  onExpandFilters: () => void;
  onTimeRangeSelect: (start: Date, end: Date) => void;
  onFocusSeries: (groupFilters: SeriesGroupFilter[]) => void;
};
