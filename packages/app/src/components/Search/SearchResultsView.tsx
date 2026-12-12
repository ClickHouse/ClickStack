import { ComponentProps, ReactNode } from 'react';
import { ClickHouseQueryError } from '@hyperdx/common-utils/dist/clickhouse';
import { Box, Flex, SegmentedControl } from '@mantine/core';

import DBSqlRowTableWithSideBar from '@/components/DBSqlRowTableWithSidebar';
import { Suggestion } from '@/hooks/useSqlSuggestions';

import { TraceHeatmapConfig } from './searchChartConfigs';
import { ResumeLiveTailButton } from './SearchFormButtons';
import { SearchHistogram } from './SearchHistogram';
import { SearchQueryErrorPanel } from './SearchQueryErrorPanel';
import { SearchStatsBar } from './SearchStatsBar';
import { SearchChartViewProps } from './searchViewTypes';
import {
  TRACE_CHART_MODES,
  TraceChartMode,
  TraceRedMetricsChart,
} from './TraceRedMetricsChart';
import {
  QUERY_KEY_PREFIX,
  RED_QUERY_KEY_PREFIX,
  SEARCH_RESULTS_PANEL_KEEP_OPEN_SELECTOR,
} from './utils';

import searchPageStyles from '@styles/SearchPage.module.scss';

type RowTableProps = ComponentProps<typeof DBSqlRowTableWithSideBar>;

type SearchResultsViewProps = SearchChartViewProps &
  Pick<
    RowTableProps,
    | 'context'
    | 'tableId'
    | 'denoiseResults'
    | 'collapseAllRows'
    | 'initialSortBy'
    | 'selectionResetKey'
    | 'onSortingChange'
    | 'onScroll'
    | 'onError'
    | 'onSidebarOpen'
    | 'onExpandedRowsChange'
    | 'onSelectedRowsChange'
    | 'onResolvedColumnsChange'
  > & {
    /** The results table's query. Undefined until the source has loaded. */
    tableConfig: RowTableProps['config'] | undefined;
    /** The Columns and Sort editors, shown above the table or the error. */
    clauseEditors: ReactNode;

    /** The trace source to chart RED metrics for, when that chart fits. */
    traceChartsSource:
      | ComponentProps<typeof TraceRedMetricsChart>['source']
      | null;
    traceChartMode: TraceChartMode;
    /** Called with null for the default mode, RED. */
    onTraceChartModeChange: (mode: TraceChartMode | null) => void;
    traceHeatmapChartConfig: TraceHeatmapConfig | undefined;
    isHeatmapChartVisible: boolean;

    /** Live tail was left, so offer a way back. */
    shouldShowLiveModeHint: boolean;
    onResumeLiveTail: () => void;

    queryError: Error | ClickHouseQueryError | null;
    whereSuggestions: Suggestion[] | null;
    onAcceptSuggestion: (where: string) => void;
  };

/** The search page's default mode: stats, chart, and the results table. */
export function SearchResultsView({
  tableConfig,
  clauseEditors,
  traceChartsSource,
  traceChartMode,
  onTraceChartModeChange,
  traceHeatmapChartConfig,
  isHeatmapChartVisible,
  shouldShowLiveModeHint,
  onResumeLiveTail,
  queryError,
  whereSuggestions,
  onAcceptSuggestion,
  context,
  tableId,
  denoiseResults,
  collapseAllRows,
  initialSortBy,
  selectionResetKey,
  onSortingChange,
  onScroll,
  onError,
  onSidebarOpen,
  onExpandedRowsChange,
  onSelectedRowsChange,
  onResolvedColumnsChange,
  ...chartView
}: SearchResultsViewProps) {
  const {
    chartConfig,
    histogramTimeChartConfig,
    totalCountConfig,
    sourceId,
    isReady,
    isLive,
    hasQueryError,
    onTimeRangeSelect,
    onFocusSeries,
  } = chartView;

  return (
    <Flex direction="column" mih="0" miw={0}>
      {histogramTimeChartConfig && totalCountConfig && (
        <>
          <SearchStatsBar
            {...chartView}
            histogramTimeChartConfig={histogramTimeChartConfig}
            totalCountConfig={totalCountConfig}
            enableParallelQueries
            // The heatmap doesn't group.
            groupBy={isHeatmapChartVisible ? null : chartView.groupBySelect}
            actions={
              <>
                {traceChartsSource != null && (
                  <SegmentedControl
                    size="xs"
                    value={traceChartMode}
                    // RED is the default, so it clears the param
                    // rather than writing traceChartMode=red.
                    onChange={v =>
                      onTraceChartModeChange(
                        TRACE_CHART_MODES.find(
                          mode => mode === v && mode !== 'red',
                        ) ?? null,
                      )
                    }
                    data={[
                      { label: 'RED', value: 'red' },
                      { label: 'Heatmap', value: 'heatmap' },
                    ]}
                  />
                )}
                {shouldShowLiveModeHint &&
                  denoiseResults != true &&
                  !isHeatmapChartVisible && (
                    <ResumeLiveTailButton
                      handleResumeLiveTail={onResumeLiveTail}
                    />
                  )}
              </>
            }
          />
          {!hasQueryError &&
            // RED/Heatmap where it fits, else the histogram; the page decides
            // which through traceChartsSource.
            (traceChartsSource != null && traceHeatmapChartConfig != null ? (
              <Box
                className={searchPageStyles.timeChartContainer}
                mih="0"
                h={240}
              >
                <TraceRedMetricsChart
                  mode={traceChartMode}
                  histogramTimeChartConfig={histogramTimeChartConfig}
                  heatmapChartConfig={traceHeatmapChartConfig}
                  source={traceChartsSource}
                  isReady={isReady}
                  queryKeyPrefix={RED_QUERY_KEY_PREFIX}
                  throughputQueryKeyPrefix={QUERY_KEY_PREFIX}
                  onTimeRangeSelect={onTimeRangeSelect}
                  onFocusSeries={onFocusSeries}
                />
              </Box>
            ) : (
              <SearchHistogram
                {...chartView}
                config={histogramTimeChartConfig}
                enableParallelQueries
              />
            ))}
        </>
      )}
      {hasQueryError && queryError ? (
        <>
          {clauseEditors != null && (
            <Box px="sm" pt="xs">
              {clauseEditors}
            </Box>
          )}
          <SearchQueryErrorPanel
            chartConfig={chartConfig}
            queryError={queryError}
            whereSuggestions={whereSuggestions}
            onAcceptSuggestion={onAcceptSuggestion}
          />
        </>
      ) : (
        <Box flex="1" mih="0" px="sm" data-testid="search-results-panel">
          {sourceId && tableConfig && (
            <DBSqlRowTableWithSideBar
              context={context}
              config={tableConfig}
              sourceId={sourceId}
              tableId={tableId}
              keepOpenSelector={SEARCH_RESULTS_PANEL_KEEP_OPEN_SELECTOR}
              onSidebarOpen={onSidebarOpen}
              onExpandedRowsChange={onExpandedRowsChange}
              enabled={isReady}
              isLive={isLive ?? true}
              queryKeyPrefix={QUERY_KEY_PREFIX}
              onScroll={onScroll}
              onError={onError}
              denoiseResults={denoiseResults}
              collapseAllRows={collapseAllRows}
              onSortingChange={onSortingChange}
              initialSortBy={initialSortBy}
              enableSmallFirstWindow
              enableRowSelection
              selectionResetKey={selectionResetKey}
              onSelectedRowsChange={onSelectedRowsChange}
              onResolvedColumnsChange={onResolvedColumnsChange}
              toolbarLeading={clauseEditors}
            />
          )}
        </Box>
      )}
    </Flex>
  );
}
