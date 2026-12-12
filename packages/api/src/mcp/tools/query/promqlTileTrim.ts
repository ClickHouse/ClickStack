import type { PromqlChartRows } from '@hyperdx/common-utils/dist/core/promqlChart';

import {
  DEFAULT_MAX_RESPONSE_CHARS,
  SIZE_NOTE_PREFIX,
  sizeNote,
  type TrimResult,
  trimToolResponse,
} from '@/utils/trimToolResponse';

type Row = PromqlChartRows['data'][number];
type SeriesLabels = NonNullable<PromqlChartRows['promqlSeriesLabels']>;

/** A PromQL tile result: rows, and the labels of the series they name. */
type PromqlTileRows = Pick<PromqlChartRows, 'data'> & {
  seriesLabels?: SeriesLabels;
};

/** The rows packRows keeps, and the labels of the series they name. */
type PackedRows = { rowCount: number; seriesLabels: SeriesLabels };

const SERIES_TRIMMED_NOTE =
  'Result was trimmed for context size. The series kept are the first ones ' +
  'the query returned, not the largest. Aggregate in the expression, e.g. ' +
  'sum by (job) (<expr>), and rank the result with ' +
  'topk(10, sum by (job) (<expr>)) to see the largest. topk on raw series ' +
  'keeps all their labels and may still be trimmed. Or narrow the time range.';

// A histogram heatmap needs `sum by (le)`, so aggregating by anything else
// breaks it; fewer steps is what shrinks it.
const HISTOGRAM_TRIMMED_NOTE =
  'Result was trimmed for context size. The buckets kept are the first ones ' +
  'the query returned. Use a coarser granularity or narrow the time range.';

/** The note on a trimmed PromQL tile result, in place of the generic one. */
export const promqlTrimmedNote = (config: { heatmap?: { mode?: string } }) =>
  config.heatmap?.mode === 'histogram'
    ? HISTOGRAM_TRIMMED_NOTE
    : SERIES_TRIMMED_NOTE;

/**
 * Trims a PromQL tile result for a tool response. trimToolResponse keeps every
 * key of an object, so the labels of thousands of series would stay far over
 * the limit after the rows that name them are cut. Instead, this keeps the
 * longest run of rows that fits along with the labels of the series they name.
 */
export function trimPromqlTileResult<T extends PromqlTileRows>(
  result: T,
  maxSize: number = DEFAULT_MAX_RESPONSE_CHARS,
): TrimResult<{ result: T }> {
  const { data: rows, seriesLabels } = result;
  if (!seriesLabels) return trimToolResponse({ result }, maxSize);
  const originalSize = JSON.stringify({ result }).length;
  if (originalSize <= maxSize) {
    return { data: { result }, isTrimmed: false, notes: [] };
  }

  // The room the rows and labels have once the rest of the result is counted.
  const budget =
    maxSize -
    JSON.stringify({ result: { ...result, data: [], seriesLabels: {} } })
      .length;
  const packed = packRows(rows, seriesLabels, budget);
  // Still over the limit only when the first row alone is; this shortens it.
  const trimmed = trimToolResponse(
    {
      result: {
        ...result,
        data: rows.slice(0, packed.rowCount),
        seriesLabels: packed.seriesLabels,
      },
    },
    maxSize,
  );
  return {
    data: trimmed.data,
    isTrimmed: true,
    notes: [
      sizeNote(originalSize, JSON.stringify(trimmed.data).length, maxSize),
      ...packNotes(rows, seriesLabels, packed),
      ...trimmed.notes.filter(note => !note.startsWith(SIZE_NOTE_PREFIX)),
    ],
  };
}

/**
 * The longest run of rows from the start that fits in `budget` chars together
 * with the labels of the series they name. Keeps at least the first row.
 */
function packRows(
  rows: Row[],
  seriesLabels: SeriesLabels,
  budget: number,
): PackedRows {
  const labelsByName = new Map(Object.entries(seriesLabels));
  const kept = new Map<string, Record<string, string>>();
  let size = 0;
  let rowCount = 0;
  for (const row of rows) {
    const name = String(row.series_name);
    // A series' labels come in with its first row.
    const labels = kept.has(name) ? undefined : labelsByName.get(name);
    const cost =
      rowSize(row, rowCount) +
      (labels ? labelEntrySize(name, labels, kept.size) : 0);
    if (rowCount > 0 && size + cost > budget) break;
    size += cost;
    rowCount++;
    if (labels) kept.set(name, labels);
  }
  return { rowCount, seriesLabels: Object.fromEntries(kept) };
}

// The chars each adds to the JSON, with a comma before all but the first:
// `{...}` in `data`, `"name":{...}` in `seriesLabels`.
const rowSize = (row: Row, index: number) =>
  JSON.stringify(row).length + (index > 0 ? 1 : 0);
const labelEntrySize = (
  name: string,
  labels: Record<string, string>,
  index: number,
) => JSON.stringify({ [name]: labels }).length - 2 + (index > 0 ? 1 : 0);

const fmt = (n: number) => n.toLocaleString('en-US');

/** Trim notes for what packRows left out. */
function packNotes(
  rows: Row[],
  seriesLabels: SeriesLabels,
  { rowCount, seriesLabels: kept }: PackedRows,
): string[] {
  const keptCount = Object.keys(kept).length;
  const removedCount = Object.keys(seriesLabels).length - keptCount;
  return [
    ...(rowCount < rows.length
      ? [`result.data: cut from ${fmt(rows.length)} to ${fmt(rowCount)} items`]
      : []),
    ...partialSeriesNote(rows, rowCount),
    `result.seriesLabels: kept for the ${fmt(keptCount)} series in result.data (${fmt(removedCount)} removed)`,
  ];
}

/**
 * A note when the last series kept has rows past the cut, so its missing
 * points don't read as a gap in the data. A series' rows are adjacent, so it
 * has when the first row cut is one of its own.
 */
function partialSeriesNote(rows: Row[], rowCount: number): string[] {
  const last = rowCount > 0 ? rows.at(rowCount - 1) : undefined;
  const next = rows.at(rowCount);
  if (!last || !next || last.series_name !== next.series_name) return [];
  const time = last.__hdx_time_bucket;
  const cut = time == null ? 'partway' : `after ${time}`;
  return [
    `result.data: the last series is cut ${cut}; its later points were trimmed, not missing from the data`,
  ];
}
