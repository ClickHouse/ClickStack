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

export function weightedSumSql(
  value: string,
  weight: string,
  cond?: string,
): string {
  return cond
    ? `sumIf(${value} * ${weight}, ${cond})`
    : `sum(${value} * ${weight})`;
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
