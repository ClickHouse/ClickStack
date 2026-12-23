import {
  BuilderChartConfig,
  ConditionFilter,
  TSource,
} from '@hyperdx/common-utils/dist/types';
import { Box, Flex } from '@mantine/core';

import { PatternFilterAction } from '@/components/Patterns/patternFilter';
import PatternTable from '@/components/PatternTable';
import { getEventBody } from '@/source';

import { SearchHistogram } from './SearchHistogram';
import { SearchStatsBar } from './SearchStatsBar';
import { SearchChartViewProps } from './searchViewTypes';
import { QUERY_KEY_PREFIX } from './utils';

type SearchPatternViewProps = SearchChartViewProps & {
  source: TSource | undefined;
  aliasWith: BuilderChartConfig['with'];
  patternColumn: string | null;
  draftPatternColumn: string;
  onDraftPatternColumnChange: (value: string) => void;
  /** Run the search with the form's values. */
  onSubmit: () => void;
  onPatternFilter: (
    filter: ConditionFilter,
    action: PatternFilterAction,
  ) => void;
};

/** The search page's Event Patterns mode. */
export function SearchPatternView({
  source,
  aliasWith,
  patternColumn,
  draftPatternColumn,
  onDraftPatternColumnChange,
  onSubmit,
  onPatternFilter,
  ...chartView
}: SearchPatternViewProps) {
  const {
    chartConfig,
    searchedTimeRange,
    histogramTimeChartConfig,
    totalCountConfig,
    hasQueryError,
  } = chartView;

  if (histogramTimeChartConfig == null || totalCountConfig == null) {
    return null;
  }

  return (
    <Flex direction="column" w="100%" gap="0px" mih="0" miw={0}>
      <SearchStatsBar
        {...chartView}
        histogramTimeChartConfig={histogramTimeChartConfig}
        totalCountConfig={totalCountConfig}
        groupBy={chartView.groupBySelect}
      />
      {!hasQueryError && (
        <SearchHistogram {...chartView} config={histogramTimeChartConfig} />
      )}
      <Box flex="1" mih="0" px="sm">
        <PatternTable
          source={source}
          config={{
            ...chartConfig,
            dateRange: searchedTimeRange,
            // Carry the source's select-alias definitions so the
            // rebuilt pattern query can filter on aliased columns
            // (e.g. `ServiceName as service`) without hitting
            // "Unknown identifier". Mirrors the results,
            // histogram, and heatmap configs.
            with: aliasWith,
          }}
          bodyValueExpression={
            source
              ? (getEventBody(source) ?? '')
              : (chartConfig.implicitColumnExpression ?? '')
          }
          patternColumn={patternColumn}
          draftPatternColumn={draftPatternColumn}
          onDraftPatternColumnChange={onDraftPatternColumnChange}
          onSubmit={onSubmit}
          onPatternFilter={onPatternFilter}
          totalCountConfig={totalCountConfig}
          totalCountQueryKeyPrefix={QUERY_KEY_PREFIX}
        />
      </Box>
    </Flex>
  );
}
