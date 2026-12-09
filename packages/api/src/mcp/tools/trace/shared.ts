import type { ChSql } from '@hyperdx/common-utils/dist/clickhouse';
import type { Metadata } from '@hyperdx/common-utils/dist/core/metadata';
import { timeFilterExpr } from '@hyperdx/common-utils/dist/core/renderChartConfig';
import type { QuerySettings } from '@hyperdx/common-utils/dist/types';

import { MCP_CLICKHOUSE_SETTINGS } from '@/mcp/tools/query/helpers';
import type { QueryBudget } from '@/mcp/utils/timeout';

export function durationDivisor(precision: number): number {
  // durationPrecision is the number of decimal digits in the stored value.
  // precision=9 → ns (divide by 1e6 for ms), precision=6 → µs (divide by 1e3),
  // precision=3 → already ms (divide by 1).
  return Math.pow(10, Math.max(0, precision - 3));
}

// MCP settings win over source.querySettings so a source can't relax the
// max_execution_time ceiling, or the readonly guard that blocks DDL/DML
// injected through raw SQL filters. With a budget, the query gets only the
// time the budget has left.
export function mcpQuerySettings(
  querySettings: QuerySettings | undefined,
  budget?: QueryBudget,
) {
  return {
    ...(querySettings
      ? Object.fromEntries(querySettings.map(s => [s.setting, s.value]))
      : {}),
    ...MCP_CLICKHOUSE_SETTINGS,
    ...(budget && { max_execution_time: budget.maxExecutionSec() }),
  };
}

export type TimeFilterParams = {
  timestampValueExpression: string;
  metadata: Metadata;
  databaseName: string;
  tableName: string;
  connectionId: string;
};

// Filters on every column of a multi-column timestampValueExpression and
// compares Date columns at day precision, so a composite "EventDate, EventTime"
// source prunes on its Date column without dropping same-day rows.
export function inclusiveTimeFilter(
  params: TimeFilterParams,
  start: Date,
  end: Date,
): Promise<ChSql> {
  return timeFilterExpr({
    ...params,
    dateRange: [start, end],
    dateRangeStartInclusive: true,
    dateRangeEndInclusive: true,
  });
}
