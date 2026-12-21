/**
 * Per-row weight SQL for a sample rate expression. Rows with a missing,
 * empty, or zero rate are unsampled, so they weigh 1 instead of being dropped.
 */
export function sampleWeightSql(sampleWeightExpression: string): string {
  return `greatest(toUInt64OrZero(toString(${sampleWeightExpression})), 1)`;
}
