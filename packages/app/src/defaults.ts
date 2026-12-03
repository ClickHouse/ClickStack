import type { BuilderChartConfigWithDateRange } from '@hyperdx/common-utils/dist/types';

// Limit defaults
export const DEFAULT_SEARCH_ROW_LIMIT = 200;
export const DEFAULT_QUERY_TIMEOUT = 60; // max_execution_time, seconds
export const DEFAULT_FILTER_KEYS_FETCH_LIMIT = 100;
export const DEFAULT_SERIES_LIMIT = 100;
// Target number of exemplar markers shown per chart (0 = unlimited).
export const DEFAULT_MAX_EXEMPLARS = 12;

// Default ceiling on distinct series the time-chart transform materializes,
// across all config types, when a tile has no explicit `seriesLimit`.
// High-cardinality group-bys (esp. raw SQL) can return tens of thousands of
// series; without this cap the client holds them all in memory while only
// DEFAULT_SERIES_LIMIT are drawn. Series beyond the effective cap are dropped
// (lowest peak first) and surfaced via a hidden-series notice. Override
// per-tile via the Display Settings "Series Limit" control.
export const MAX_RENDERED_TIME_CHART_SERIES = 250;

// Stacked bars draw one rect per series per time bucket, so their render cost
// grows with series x buckets rather than with series alone like lines do.
// By default they draw only as many series as fit in this many bars, e.g. 25
// series over 60 buckets. 100 series over 60 buckets took ~4x longer to render.
export const MAX_DEFAULT_STACKED_BARS = 1500;
// Floor for that cap, so a fine granularity still shows a useful breakdown.
export const MIN_DEFAULT_STACKED_BAR_SERIES = 10;

// Upper bound on rows the pinned tooltip renders once "load all series" is
// active. The tooltip body scrolls, but each row mounts several Mantine
// Tooltips (Search/Copy/Focus), so we don't render the full materialized set
// (up to MAX_LOADABLE_TIME_CHART_SERIES) — that could mount thousands of
// popovers and hang the tab. This ceiling is far above the 20-row preview
// (MAX_TOOLTIP_ROWS) and the drawn-line cap (HARD_LINES_LIMIT = 100), so "load
// all" reveals a meaningfully larger, scrollable list; series beyond it remain
// summarized in the tooltip's "+N more" line.
export const MAX_EXPANDED_TOOLTIP_ROWS = 500;

// Hard ceiling for the "load all series" escape hatch. Clicking the
// hidden-series notice (or the pinned tooltip's "+N more") opts into rendering
// beyond the default cap, but we still bound materialization so a runaway
// high-cardinality raw-SQL result (tens of thousands of series) can't exhaust
// browser memory / hang the tab. 5000 is a generous ceiling far above both the
// default materialize cap (MAX_RENDERED_TIME_CHART_SERIES) and the draw cap
// (HARD_LINES_LIMIT); drawn lines remain bounded by HARD_LINES_LIMIT regardless.
export const MAX_LOADABLE_TIME_CHART_SERIES = 5000;

/**
 * Default draw limit for a stacked bar chart with `bucketCount` time buckets:
 * as many series as fit in MAX_DEFAULT_STACKED_BARS, clamped to
 * [MIN_DEFAULT_STACKED_BAR_SERIES, DEFAULT_SERIES_LIMIT].
 */
export function getStackedBarSeriesCap(bucketCount: number): number {
  // An unknown bucket count (e.g. an unparseable granularity) keeps the
  // regular draw cap.
  if (!Number.isFinite(bucketCount) || bucketCount <= 0) {
    return DEFAULT_SERIES_LIMIT;
  }
  return Math.min(
    DEFAULT_SERIES_LIMIT,
    Math.max(
      MIN_DEFAULT_STACKED_BAR_SERIES,
      Math.floor(MAX_DEFAULT_STACKED_BARS / bucketCount),
    ),
  );
}

/**
 * Resolve the effective client-side render cap from a tile's `seriesLimit`
 * (see SharedChartSettingsSchema): null/undefined → `defaultCap`, exactly 0 →
 * unlimited (Infinity), a positive integer N → N. Anything else (NaN, negative,
 * non-integer — possible via the Mixed Mongo field or unvalidated form state)
 * falls back to `defaultCap` so a bad value can't silently disable the guard.
 */
export function resolveRenderedSeriesCap(
  seriesLimit: number | null | undefined,
  defaultCap: number = MAX_RENDERED_TIME_CHART_SERIES,
): number {
  if (seriesLimit === 0) {
    return Number.POSITIVE_INFINITY;
  }
  if (
    seriesLimit == null ||
    !Number.isInteger(seriesLimit) ||
    seriesLimit < 0
  ) {
    return defaultCap;
  }
  return seriesLimit;
}

export function searchChartConfigDefaults(
  team: any | undefined | null,
): Partial<BuilderChartConfigWithDateRange> {
  return {
    limit: {
      limit: team?.searchRowLimit ?? DEFAULT_SEARCH_ROW_LIMIT,
    },
  };
}
