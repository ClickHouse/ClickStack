import { getPromqlSeries } from '@hyperdx/common-utils/dist/core/promql';
import { isPromqlChartConfig } from '@hyperdx/common-utils/dist/guards';
import { ChartConfigWithOptDateRange } from '@hyperdx/common-utils/dist/types';

/**
 * A config without its sliding time window, which changes only when the query
 * is re-authored: live ranges tick the window, and dashboard tiles rebuild the
 * config object every render.
 */
export function getQueryShape(
  config: ChartConfigWithOptDateRange,
): Record<string, unknown> {
  const shape: Record<string, unknown> = { ...config };
  delete shape.dateRange;
  delete shape.granularity;
  delete shape.dateRangeEndInclusive;
  return shape;
}

/**
 * A config without the fields that only shape the cached response on the
 * client, for use as a cache key: changing one should not trigger a requery.
 */
export function stripClientSideConfigFields(
  config: ChartConfigWithOptDateRange,
): ChartConfigWithOptDateRange {
  if (!isPromqlChartConfig(config)) return config;
  return {
    ...config,
    promqlExpression: getPromqlSeries(config).map(
      ({ reducer: _reducer, ...series }) => series,
    ),
  };
}
