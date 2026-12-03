import { formatDuration, intervalToDuration } from 'date-fns';
import { RelativeDateRange } from '@hyperdx/common-utils/dist/types';

import {
  LIVE_TAIL_DURATION_MS,
  RELATIVE_TIME_OPTIONS,
} from '@/components/TimePicker/utils';
import { parseRelativeTimeQuery } from '@/timeQuery';

/**
 * URL params that mean the link already chose a time, so a saved search's
 * default time range must not override it. Not `from`/`to`: live tail writes
 * those on every tick and they mean live tail unless `isLive=false` is also
 * set, which every link to a specific window (alerts, save redirects) carries.
 */
const EXPLICIT_TIME_PARAMS = ['isLive', 'liveInterval'] as const;

export function hasExplicitTimeParams(search: string): boolean {
  const params = new URLSearchParams(search);
  return EXPLICIT_TIME_PARAMS.some(key => params.has(key));
}

const SNAP_TOLERANCE_MS = 1000;
// Slack for re-parse drift and time spent editing before saving. Fixed, so a
// long custom range that ended days ago never reads as "the past N".
const ENDS_NOW_TOLERANCE_MS = 5 * 60 * 1000;

/** Durations live tail can stream (the presets with relative support). */
export function isLiveTailDuration(durationMs: number): boolean {
  return RELATIVE_TIME_OPTIONS.some(
    option =>
      option !== 'divider' && option[2] === true && option[1] === durationMs,
  );
}

export type SavedSearchLanding =
  | { kind: 'live'; intervalMs: number }
  | { kind: 'window'; range: [Date, Date] };

/**
 * How to open a saved search, or null to keep today's default. Ranges live
 * tail supports open as live tail; longer ones open as a window ending now.
 */
export function getSavedSearchLanding(
  stored: RelativeDateRange | null | undefined,
  search: string,
  nowMs: number,
): SavedSearchLanding | null {
  if (stored == null || hasExplicitTimeParams(search)) return null;
  const durationMs = stored.value * 1000;
  if (isLiveTailDuration(durationMs)) {
    return { kind: 'live', intervalMs: durationMs };
  }
  // Whole seconds, so re-parsing the displayed text on the first submit lands
  // on the same from/to.
  return { kind: 'window', range: parseRelativeTimeQuery(durationMs, nowMs) };
}

/** Duration of a window as a relative range, snapped to the nearest preset. */
export function toDefaultTimeRange(durationMs: number): RelativeDateRange {
  for (const option of RELATIVE_TIME_OPTIONS) {
    if (option === 'divider') continue;
    if (Math.abs(option[1] - durationMs) <= SNAP_TOLERANCE_MS) {
      return { type: 'relative', value: option[1] / 1000 };
    }
  }
  return { type: 'relative', value: Math.round(durationMs / 1000) };
}

/** A window only reads as "the past N" if it ends about now. */
export function isRangeEndingNow(
  [, end]: [Date, Date],
  nowMs: number,
): boolean {
  return Math.abs(end.getTime() - nowMs) <= ENDS_NOW_TOLERANCE_MS;
}

/** "1 day", "1 hour 30 minutes". Anchored at epoch 0 so DST never shifts it. */
export function formatRelativeDuration(seconds: number): string {
  return formatDuration(intervalToDuration({ start: 0, end: seconds * 1000 }));
}

/** The relative range the window on screen came from, e.g. a picked preset. */
export type WindowPreset = { durationMs: number; endMs: number };

// Covers the gap between recording a preset and the time query parsing it.
const PRESET_MATCH_TOLERANCE_MS = 2000;

/** The window a time picker preset label (e.g. "Last 1 days") gives now. */
export function getPresetWindow(
  label: string,
  nowMs: number,
): WindowPreset | null {
  const option = RELATIVE_TIME_OPTIONS.find(
    o => o !== 'divider' && o[0] === label,
  );
  if (option == null || option === 'divider') return null;
  return { durationMs: option[1], endMs: nowMs };
}

export type CurrentTimeRange =
  | { kind: 'live'; intervalMs: number }
  | { kind: 'window'; range: [Date, Date] };

/**
 * What saving does with the time range on screen.
 * - `value`: the `defaultTimeRange` to send. A range to store, null to clear,
 *   or undefined to omit the key (the server keeps what is stored on update).
 * - `opensWith`: what the saved search will open with; null means live tail.
 * - `customRangeIgnored`: the range on screen is custom and is not saved.
 */
export function getSaveTimeRangeOutcome({
  current,
  preset,
  stored,
  isUpdate,
  nowMs,
}: {
  current: CurrentTimeRange;
  /** Where the window came from; lets an aged preset window still save. */
  preset?: WindowPreset | null;
  stored: RelativeDateRange | null | undefined;
  isUpdate: boolean;
  nowMs: number;
}): {
  value: RelativeDateRange | null | undefined;
  opensWith: RelativeDateRange | null;
  customRangeIgnored: boolean;
} {
  if (current.kind === 'live') {
    // Plain live tail is what a search opens with when nothing is stored.
    if (current.intervalMs === LIVE_TAIL_DURATION_MS) {
      return {
        value: isUpdate && stored != null ? null : undefined,
        opensWith: null,
        customRangeIgnored: false,
      };
    }
    const range = toDefaultTimeRange(current.intervalMs);
    return { value: range, opensWith: range, customRangeIgnored: false };
  }
  const [start, end] = current.range;
  const durationMs = end.getTime() - start.getTime();
  const fromPreset =
    preset != null &&
    Math.abs(end.getTime() - preset.endMs) <= PRESET_MATCH_TOLERANCE_MS &&
    Math.abs(durationMs - preset.durationMs) <= PRESET_MATCH_TOLERANCE_MS;
  if (fromPreset || isRangeEndingNow(current.range, nowMs)) {
    const range = toDefaultTimeRange(durationMs);
    return { value: range, opensWith: range, customRangeIgnored: false };
  }
  // A window in the past (e.g. brushed on the histogram) doesn't read as
  // "the past N", so it is never saved; an update keeps what is stored.
  return {
    value: undefined,
    opensWith: isUpdate ? (stored ?? null) : null,
    customRangeIgnored: true,
  };
}
