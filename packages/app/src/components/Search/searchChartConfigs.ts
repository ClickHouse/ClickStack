import { SearchChartConfig } from '@hyperdx/common-utils/dist/core/searchChartConfig';
import { getReferencedWithClauses } from '@hyperdx/common-utils/dist/core/utils';
import {
  BuilderChartConfig,
  BuilderChartConfigWithDateRange,
  DisplayType,
  TSource,
} from '@hyperdx/common-utils/dist/types';

import {
  resolveSearchGroupBy,
  SearchGroupByParam,
} from '@/components/SearchGroupBy/searchGroupBy';

type AliasWith = BuilderChartConfig['with'];

/** The results histogram: a count over time for the searched rows. */
export function buildSearchHistogramConfig({
  chartConfig,
  source,
  groupByParam,
  aliasWith,
  dateRange,
  eventTableSelect,
}: {
  chartConfig: SearchChartConfig;
  source: TSource | undefined;
  groupByParam: SearchGroupByParam;
  aliasWith: AliasWith;
  dateRange: [Date, Date];
  /** The results table's SELECT, kept for "View Events" links. */
  eventTableSelect: string | undefined;
}) {
  const groupBy = resolveSearchGroupBy(groupByParam, source);
  return {
    ...chartConfig,
    select: [
      {
        aggFn: 'count',
        aggCondition: '',
        valueExpression: '',
      },
    ],
    orderBy: undefined,
    granularity: 'auto',
    dateRange,
    displayType: DisplayType.StackedBar,
    // Everything but the table's select and sort can reference an alias,
    // including the body, timestamp and sample-weight expressions.
    with: getReferencedWithClauses(aliasWith, [
      JSON.stringify({ ...chartConfig, select: '', orderBy: '' }),
      groupBy ?? '',
    ]),
    // Preserve the original table select string for "View Events" links.
    // convertToTimeChartConfig drops it from the query key.
    eventTableSelect,
    // Never align to granularity boundaries on the search page: the histogram
    // and total count must reflect the user's exact selected range so they
    // match the rows shown in the results table. Aligning to bucket
    // boundaries (e.g. expanding a 2s selection to a 15s bucket) inflates
    // the count beyond what the table shows. In live mode this also avoids
    // stale cached data from an unchanging aligned end date.
    alignDateRangeToGranularity: false,
    // Make sure the end date is inclusive so that the histogram and table counts match
    dateRangeEndInclusive: true,
    groupBy,
  } satisfies BuilderChartConfigWithDateRange;
}

/**
 * Base config for the trace heatmap, like the delta-view heatmap's. The
 * table's sort is dropped: the chart keys its uPlot instance on the config,
 * so sorting a column would otherwise rebuild it.
 */
export function buildTraceHeatmapConfig({
  chartConfig,
  aliasWith,
  dateRange,
}: {
  chartConfig: SearchChartConfig;
  aliasWith: AliasWith;
  dateRange: [Date, Date];
}) {
  return {
    ...chartConfig,
    orderBy: undefined,
    dateRange,
    with: aliasWith,
  } satisfies BuilderChartConfigWithDateRange;
}

/** The config the filter sidebar and filter pills query with. */
export function buildSearchFiltersConfig({
  chartConfig,
  aliasWith,
  dateRange,
}: {
  /** Null until the source has loaded. */
  chartConfig: SearchChartConfig | null;
  aliasWith: AliasWith;
  dateRange: [Date, Date];
}): BuilderChartConfigWithDateRange {
  const overrides = {
    orderBy: undefined,
    dateRange,
    with: aliasWith,
  } as const;
  return chartConfig
    ? {
        ...chartConfig,
        ...overrides,
      }
    : {
        timestampValueExpression: '',
        connection: '',
        from: {
          databaseName: '',
          tableName: '',
        },
        where: '',
        select: '',
        ...overrides,
      };
}

export type SearchHistogramConfig = ReturnType<
  typeof buildSearchHistogramConfig
>;
export type TraceHeatmapConfig = ReturnType<typeof buildTraceHeatmapConfig>;
