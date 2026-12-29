import { isRatioChartConfig } from '@/core/renderChartConfig';
import { isBuilderChartConfig } from '@/guards';
import {
  BuilderChartConfig,
  ChartConfig,
  ChartConfigWithOptDateRange,
  DerivedColumn,
  MetricFormula,
  NumberFormat,
  SelectList,
  SourceKind,
} from '@/types';

// Aggregate functions whose output preserves the unit of the input value.
// count and count_distinct produce dimensionless counts and should not
// inherit the duration format.
const DURATION_PRESERVING_AGG_FNS = new Set([
  'avg',
  'min',
  'max',
  'sum',
  'any',
  'last_value',
  'quantile',
  'quantileMerge',
  'p50',
  'p90',
  'p95',
  'p99',
  'heatmap',
  'histogram',
  'histogramMerge',
]);

function isDurationPreservingAggFn(aggFn: string | undefined): boolean {
  if (!aggFn) return true; // no aggFn means raw expression — preserve unit
  // Handle combinator forms like "avgIf", "quantileIfState"
  const baseFn = aggFn.replace(/If(State|Merge)?$/, '');
  return DURATION_PRESERVING_AGG_FNS.has(baseFn);
}

// Structural rather than TSource so the API's source type, whose connection
// is widened for Mongoose, is accepted too.
export type NumberFormatSource = {
  kind: SourceKind;
  durationExpression?: string;
  durationPrecision?: number;
};

/**
 * Returns a NumberFormat for duration display if the given select expressions
 * exactly matches a trace source's durationExpression. Returns undefined if
 * no match is detected.
 *
 * Only applies when the aggregate function preserves the unit of the input
 * (e.g. avg, min, max, sum, p95). Functions like count and count_distinct
 * produce dimensionless values and are skipped.
 *
 * Uses exact match only — the duration expression can be arbitrary SQL,
 * so substring or regex matching would be fragile.
 */
export function getTraceDurationNumberFormat(
  source: NumberFormatSource | undefined,
  selectExpression: { valueExpression?: string; aggFn?: string },
): NumberFormat | undefined {
  if (!source || source.kind !== SourceKind.Trace || !source.durationExpression)
    return undefined;

  const durationExpr = source.durationExpression;
  const precision = source.durationPrecision ?? 9;

  if (!selectExpression.valueExpression) return undefined;
  if (!isDurationPreservingAggFn(selectExpression.aggFn)) return undefined;

  if (selectExpression.valueExpression === durationExpr) {
    return {
      output: 'duration',
      factor: Math.pow(10, -precision),
    };
  }

  return undefined;
}

/**
 * The formula projection settings of a builder config, or undefined when
 * formulas don't apply (non-builder configs or no formulas configured).
 * Source-kind agnostic: metric formulas render through the composed
 * multi-series query and event (log/trace) formulas compile inline, but both
 * project the same column shape (operands unless hidden, then formulas).
 */
export function getFormulaConfig(
  config: ChartConfig | ChartConfigWithOptDateRange,
): FormulaConfig | undefined {
  return isBuilderChartConfig(config)
    ? getBuilderFormulaConfig(config)
    : undefined;
}

type FormulaConfig = { formulas: MetricFormula[]; operandsHidden: boolean };

function getBuilderFormulaConfig(
  config: Pick<BuilderChartConfig, 'formulas' | 'showOperandSeries'>,
): FormulaConfig | undefined {
  if (!config.formulas?.length) {
    return undefined;
  }
  return {
    formulas: config.formulas,
    operandsHidden: config.showOperandSeries === false,
  };
}

/**
 * The number format of each value column a builder config's query returns,
 * in result-column order, ahead of any group-by passthrough columns. Mirrors
 * the projection built by the query renderer:
 *  - formula configs project the operand series (unless hidden), then one
 *    column per formula;
 *  - ratio configs merge their two series into one column;
 *  - everything else projects one column per select entry.
 *
 * A series uses its own numberFormat, then the config's, then the inferred
 * trace-duration format. Entries are undefined where none applies.
 *
 * Accepts saved (tile/alert) configs as well as query configs, so it only
 * picks the fields it reads. A string select has no per-series formats, so
 * it resolves to no columns.
 */
export function getValueColumnNumberFormats(
  config: Pick<
    BuilderChartConfig,
    'numberFormat' | 'formulas' | 'showOperandSeries' | 'seriesReturnType'
  > & { select?: SelectList },
  source: NumberFormatSource | undefined,
): (NumberFormat | undefined)[] {
  const { select } = config;
  if (!Array.isArray(select)) {
    return [];
  }

  const seriesFormat = (series: DerivedColumn) =>
    series.numberFormat ??
    config.numberFormat ??
    getTraceDurationNumberFormat(source, series);

  const formulaConfig = getBuilderFormulaConfig(config);
  if (formulaConfig) {
    return [
      ...(formulaConfig.operandsHidden ? [] : select.map(seriesFormat)),
      ...formulaConfig.formulas.map(
        formula => formula.numberFormat ?? config.numberFormat,
      ),
    ];
  }

  if (isRatioChartConfig(select, config)) {
    return [
      select[0]?.numberFormat ?? select[1]?.numberFormat ?? config.numberFormat,
    ];
  }

  return select.map(seriesFormat);
}
