import { getSampleWeightExpression } from '@/types';

/**
 * SQL for aggregations corrected for upstream (1-in-N) sampling. `weight` is
 * the per-row weight SQL from sampleWeightSql, and `cond` an optional row
 * condition that switches each aggregate to its -If form.
 */

/**
 * Per-row weight SQL for a sample rate expression. Rows with a missing,
 * empty, or zero rate are unsampled, so they weigh 1 instead of being dropped.
 */
export function sampleWeightSql(sampleWeightExpression: string): string {
  return `greatest(toUInt64OrZero(toString(${sampleWeightExpression})), 1)`;
}

/** Estimated event count: the sum of row weights. */
export function weightedCountSql(weight: string, cond?: string): string {
  return cond ? `sumIf(${weight}, ${cond})` : `sum(${weight})`;
}

/** Casts `value` to Float64 so an integer value times the UInt64 weight cannot wrap. */
export function weightedSumSql(
  value: string,
  weight: string,
  cond?: string,
): string {
  const product = `toFloat64(${value}) * ${weight}`;
  return cond ? `sumIf(${product}, ${cond})` : `sum(${product})`;
}

/** `cond` is required: it must exclude rows whose value is NULL from the divisor. */
export function weightedAvgSql(
  value: string,
  weight: string,
  cond: string,
): string {
  return `${weightedSumSql(value, weight, cond)} / nullIf(${weightedCountSql(weight, cond)}, 0)`;
}

/** Approximate: quantileTDigestWeighted takes UInt32 weights. */
export function weightedQuantileSql(
  level: number,
  value: string,
  weight: string,
  cond?: string,
): string {
  const args = `${value}, toUInt32(${weight})${cond ? `, ${cond}` : ''}`;
  return `quantileTDigestWeighted${cond ? 'If' : ''}(${level})(${args})`;
}

type SampledSource = Parameters<typeof getSampleWeightExpression>[0];

/** Per-row weight SQL for a sampled trace source; undefined when unsampled. */
export function sourceSampleWeightSql(
  source: SampledSource,
): string | undefined {
  const weightExpr = getSampleWeightExpression(source);
  return weightExpr ? sampleWeightSql(weightExpr) : undefined;
}

/*
 * Helpers for callers that fetch sampled rows and count them in JS (pattern
 * mining, event deltas) instead of aggregating in ClickHouse.
 */

/** Sample-row column holding the events the row stands for (sampled trace sources). */
const SAMPLE_WEIGHT_COLUMN = '__hdx_sample_weight';

/** Events a fetched row stands for: its sample weight column, or 1 when unsampled. */
export function sampleRowWeight(row: Record<string, unknown>): number {
  const { [SAMPLE_WEIGHT_COLUMN]: raw } = row;
  const w = Number(raw);
  return Number.isFinite(w) && w > 0 ? w : 1;
}

/**
 * Select list and total for one window. On a sampled trace source each row
 * also selects its weight, and the total is the weighted (estimated) count.
 */
export function sampleSelects(
  source: SampledSource,
  sampleSelect: string,
): { sampleSelect: string; countSelect: string; weighted: boolean } {
  const weight = sourceSampleWeightSql(source);
  if (!weight) {
    return { sampleSelect, countSelect: 'count() as total', weighted: false };
  }
  return {
    sampleSelect: `${sampleSelect}, ${weight} as ${SAMPLE_WEIGHT_COLUMN}`,
    countSelect: `${weightedCountSql(weight)} as total`,
    weighted: true,
  };
}

/** Split the sample weight column off fetched rows, so it is not ranked as a property. */
export function splitWeights(rows: Record<string, unknown>[]): {
  rows: Record<string, unknown>[];
  weights: number[];
} {
  const stripped: Record<string, unknown>[] = [];
  const weights: number[] = [];
  for (const row of rows) {
    const { [SAMPLE_WEIGHT_COLUMN]: _weight, ...rest } = row;
    stripped.push(rest);
    weights.push(sampleRowWeight(row));
  }
  return { rows: stripped, weights };
}
