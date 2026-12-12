import type { SearchChartConfig } from '@hyperdx/common-utils/dist/core/searchChartConfig';
import { fromPartial } from '@total-typescript/shoehorn';

import { buildSearchHistogramConfig } from '@/components/Search/searchChartConfigs';
import type { SearchChartViewProps } from '@/components/Search/searchViewTypes';

const searchedTimeRange: [Date, Date] = [new Date(1000), new Date(2000)];

export const chartConfig = fromPartial<SearchChartConfig>({
  select: 'Timestamp, Body',
  from: { databaseName: 'db', tableName: 'logs' },
  where: 'level:error',
  whereLanguage: 'lucene',
  orderBy: 'Timestamp DESC',
  timestampValueExpression: 'Timestamp',
  implicitColumnExpression: 'Body',
  connection: 'conn',
});

export const histogramConfig = buildSearchHistogramConfig({
  chartConfig,
  source: undefined,
  groupByParam: null,
  aliasWith: undefined,
  dateRange: searchedTimeRange,
  eventTableSelect: 'Timestamp, Body',
});

/** Props for a results or pattern view with a loaded search and no error. */
export const chartViewProps = (
  overrides: Partial<SearchChartViewProps> = {},
): SearchChartViewProps => ({
  chartConfig,
  searchedTimeRange,
  histogramTimeChartConfig: histogramConfig,
  totalCountConfig: histogramConfig,
  isCustomGroupBy: false,
  sourceId: 'logs',
  groupBySelect: 'Group by control',
  isReady: true,
  isLive: false,
  isSearching: false,
  searchElapsedMs: 120,
  hasQueryError: false,
  isCompact: false,
  filtersCollapsed: false,
  onExpandFilters: jest.fn(),
  onTimeRangeSelect: jest.fn(),
  onFocusSeries: jest.fn(),
  ...overrides,
});
