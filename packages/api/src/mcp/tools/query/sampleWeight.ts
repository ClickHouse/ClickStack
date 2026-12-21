import {
  sampleWeightSql,
  weightedCountSql,
} from '@hyperdx/common-utils/dist/core/sampleWeight';
import { getSampleWeightExpression } from '@hyperdx/common-utils/dist/types';

/**
 * Helpers for MCP tools that fetch sampled rows and do their own counting
 * (event patterns, emerging signals, denoise, event deltas), so they correct
 * for a trace source's upstream sampling as the chart renderer does.
 */

/** Sample-row column holding the events the row stands for (sampled trace sources). */
export const SAMPLE_WEIGHT_COLUMN = '__hdx_sample_weight';

/** Events a fetched row stands for: its sample weight column, or 1 when unsampled. */
export function sampleRowWeight(row: Record<string, unknown>): number {
  const w = Number(row[SAMPLE_WEIGHT_COLUMN]);
  return Number.isFinite(w) && w > 0 ? w : 1;
}

type SampledSource = Parameters<typeof getSampleWeightExpression>[0];

/** Per-row weight SQL for a sampled trace source; undefined when unsampled. */
export function sourceSampleWeightSql(
  source: SampledSource,
): string | undefined {
  const weightExpr = getSampleWeightExpression(source);
  return weightExpr ? sampleWeightSql(weightExpr) : undefined;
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
