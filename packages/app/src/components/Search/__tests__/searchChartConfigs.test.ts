import type { SearchChartConfig } from '@hyperdx/common-utils/dist/core/searchChartConfig';
import { aliasMapToWithClauses } from '@hyperdx/common-utils/dist/core/utils';
import {
  DisplayType,
  SourceKind,
  type TSource,
} from '@hyperdx/common-utils/dist/types';
import { renderHook } from '@testing-library/react';
import { fromPartial } from '@total-typescript/shoehorn';

import {
  buildSearchFiltersConfig,
  buildSearchHistogramConfig,
  buildTraceHeatmapConfig,
} from '@/components/Search/searchChartConfigs';
import { useSearchChartConfigs } from '@/components/Search/useSearchChartConfigs';

const dateRange: [Date, Date] = [new Date(1000), new Date(2000)];

const source = fromPartial<TSource>({
  id: 'logs',
  kind: SourceKind.Log,
  severityTextExpression: 'SeverityText',
});

const chartConfig = fromPartial<SearchChartConfig>({
  select: 'Timestamp, Body',
  from: { databaseName: 'db', tableName: 'logs' },
  where: 'level:error',
  whereLanguage: 'lucene',
  orderBy: 'Timestamp DESC',
  timestampValueExpression: 'Timestamp',
  connection: 'conn',
});

const aliasWith = aliasMapToWithClauses({ message: 'upper(Body)' });

describe('buildSearchHistogramConfig', () => {
  const build = (
    overrides: Partial<Parameters<typeof buildSearchHistogramConfig>[0]> = {},
  ) =>
    buildSearchHistogramConfig({
      chartConfig,
      source,
      groupByParam: null,
      aliasWith: undefined,
      dateRange,
      eventTableSelect: 'Timestamp, Body',
      ...overrides,
    });

  it('counts the searched rows over the exact range', () => {
    expect(build()).toMatchObject({
      select: [{ aggFn: 'count', aggCondition: '', valueExpression: '' }],
      where: 'level:error',
      orderBy: undefined,
      granularity: 'auto',
      dateRange,
      displayType: DisplayType.StackedBar,
      alignDateRangeToGranularity: false,
      dateRangeEndInclusive: true,
      eventTableSelect: 'Timestamp, Body',
    });
  });

  it('groups by the source default unless a group by is given', () => {
    expect(build().groupBy).toBe('SeverityText');
    expect(build({ groupByParam: 'ServiceName' }).groupBy).toBe('ServiceName');
    expect(build({ groupByParam: '' }).groupBy).toBeUndefined();
  });

  // The table's SELECT is replaced by count(), so its aliases only matter
  // where another clause references them.
  it('keeps only the alias clauses the query still references', () => {
    expect(build({ aliasWith }).with).toBeUndefined();
    expect(build({ aliasWith, groupByParam: 'message' }).with).toEqual(
      aliasWith,
    );
  });
});

describe('buildTraceHeatmapConfig', () => {
  it('drops the table sort and keeps every alias', () => {
    expect(
      buildTraceHeatmapConfig({ chartConfig, aliasWith, dateRange }),
    ).toMatchObject({
      select: 'Timestamp, Body',
      orderBy: undefined,
      dateRange,
      with: aliasWith,
    });
  });
});

describe('buildSearchFiltersConfig', () => {
  it('uses the searched config without its sort', () => {
    expect(
      buildSearchFiltersConfig({ chartConfig, aliasWith, dateRange }),
    ).toMatchObject({
      from: { databaseName: 'db', tableName: 'logs' },
      where: 'level:error',
      orderBy: undefined,
      dateRange,
      with: aliasWith,
    });
  });

  it('returns an empty config until the source has loaded', () => {
    expect(
      buildSearchFiltersConfig({
        chartConfig: null,
        aliasWith: undefined,
        dateRange,
      }),
    ).toEqual({
      timestampValueExpression: '',
      connection: '',
      from: { databaseName: '', tableName: '' },
      where: '',
      select: '',
      orderBy: undefined,
      dateRange,
      with: undefined,
    });
  });
});

describe('useSearchChartConfigs', () => {
  const render = (
    groupByParam: string | null,
    config: SearchChartConfig | null = chartConfig,
  ) =>
    renderHook(() =>
      useSearchChartConfigs({
        chartConfig: config,
        searchedSource: source,
        searchedSelect: 'Timestamp, Body',
        searchedTimeRange: dateRange,
        groupByParam,
        aliasWith: undefined,
      }),
    ).result.current;

  // One object, so the histogram and the total count share one query.
  it('reuses the histogram config for the total count by default', () => {
    const configs = render(null);

    expect(configs.isCustomGroupBy).toBe(false);
    expect(configs.totalCountConfig).toBe(configs.histogramTimeChartConfig);
  });

  it('counts totals with the default grouping under a custom group by', () => {
    const configs = render('ServiceName');

    expect(configs.isCustomGroupBy).toBe(true);
    expect(configs.histogramTimeChartConfig?.groupBy).toBe('ServiceName');
    expect(configs.totalCountConfig?.groupBy).toBe('SeverityText');
  });

  it('has no histogram or heatmap until the source has loaded', () => {
    const configs = render(null, null);

    expect(configs.histogramTimeChartConfig).toBeUndefined();
    expect(configs.totalCountConfig).toBeUndefined();
    expect(configs.traceHeatmapChartConfig).toBeUndefined();
    expect(configs.filtersChartConfig.from).toEqual({
      databaseName: '',
      tableName: '',
    });
  });
});
