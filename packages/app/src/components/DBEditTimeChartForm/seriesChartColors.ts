import { isRatioChartConfig } from '@hyperdx/common-utils/dist/core/renderChartConfig';
import { isBuilderChartConfig } from '@hyperdx/common-utils/dist/guards';
import { ChartConfigWithOptDateRange } from '@hyperdx/common-utils/dist/types';

import { TimeChartSeriesColors } from '@/ChartUtils';
import { getBuilderValueColumnCount, getFormulaConfig } from '@/source';

export type SeriesChartColors = {
  series: (string | undefined)[];
  formulas: (string | undefined)[];
};

/**
 * Maps the colors a time chart drew onto the editor's series and formulas.
 * Uses the same positional column contract as `useChartNumberFormats`.
 * Returns undefined when the chart doesn't match the config (stale or
 * grouped), so cards show no color rather than a wrong one.
 */
export function getSeriesChartColors(
  config: ChartConfigWithOptDateRange | undefined,
  colors: TimeChartSeriesColors | undefined,
): SeriesChartColors | undefined {
  if (
    colors == null ||
    colors.isGrouped ||
    config == null ||
    !isBuilderChartConfig(config) ||
    !Array.isArray(config.select) ||
    colors.valueColumns.length !== getBuilderValueColumnCount(config)
  ) {
    return undefined;
  }

  const colorAt = (position: number) => {
    const column = colors.valueColumns[position];
    return column == null ? undefined : colors.colorByColumn[column];
  };

  const formulaConfig = getFormulaConfig(config);
  if (formulaConfig) {
    const operandCount = formulaConfig.operandsHidden
      ? 0
      : config.select.length;
    return {
      series: config.select.map((_, i) =>
        formulaConfig.operandsHidden ? undefined : colorAt(i),
      ),
      formulas: formulaConfig.formulas.map((_, i) => colorAt(operandCount + i)),
    };
  }

  if (isRatioChartConfig(config.select, config)) {
    const color = colorAt(0);
    return { series: config.select.map(() => color), formulas: [] };
  }

  return { series: config.select.map((_, i) => colorAt(i)), formulas: [] };
}
