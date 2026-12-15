import {
  ALERT_INTERVAL_TO_MINUTES,
  AlertErrorType,
  AlertThresholdType,
} from '@hyperdx/common-utils/dist/types';

import {
  type AlertEvaluationEntry,
  getAlertEvaluations,
} from '@/controllers/alertHistory';
import { AlertState, type IAlertError } from '@/models/alert';

import {
  type AlertHistoryRange,
  type AlertHistoryTarget,
  type Firing,
  getFirings,
  summarizeFirings,
} from './alertFirings';

const EVALUATIONS_PAGE_SIZE = 200;
// Bounds the Mongo work for one call: at most this many pages of
// EVALUATIONS_PAGE_SIZE windows are read for peak values and error counts.
const MAX_EVALUATION_PAGES = 20;
const MAX_FIRINGS = 50;
const MAX_HISTORY_ENTRIES = 20;
const MAX_GROUPS_PER_ENTRY = 5;
const MAX_NOTIFICATION_ERRORS = 5;

/** Newest-first evaluation windows in the range, bounded by MAX_EVALUATION_PAGES. */
async function collectEvaluations(
  { alertId, interval }: AlertHistoryTarget,
  { startTime, endTime }: AlertHistoryRange,
) {
  const windows: AlertEvaluationEntry[] = [];
  let before: Date | undefined;
  let pages = 0;
  let coveredFrom: Date | undefined;
  for (;;) {
    const page = await getAlertEvaluations({
      alertId,
      interval,
      limit: EVALUATIONS_PAGE_SIZE,
      startTime,
      endTime,
      before,
    });
    pages++;
    windows.push(...page.data);
    if (!page.hasMore || page.nextBefore == null) break;
    if (pages >= MAX_EVALUATION_PAGES) {
      coveredFrom = page.nextBefore;
      break;
    }
    before = page.nextBefore;
  }
  return { windows, pages, coveredFrom };
}

/** The condition's state, ignoring notification failures. ERROR only when the evaluation failed. */
function conditionState(entry: AlertEvaluationEntry): AlertState {
  return entry.conditionState ?? entry.state;
}

function splitErrors(errors: IAlertError[] | undefined) {
  const notification = (errors ?? []).filter(
    e => e.type === AlertErrorType.WEBHOOK_ERROR,
  );
  const evaluation = (errors ?? []).filter(
    e => e.type !== AlertErrorType.WEBHOOK_ERROR,
  );
  return { notification, evaluation };
}

const isBelowThreshold = (thresholdType?: AlertThresholdType) =>
  thresholdType === AlertThresholdType.BELOW ||
  thresholdType === AlertThresholdType.BELOW_OR_EQUAL;

function firingValues(entry: AlertEvaluationEntry): number[] {
  if (entry.groups != null && entry.groups.length > 0) {
    return entry.groups.flatMap(g =>
      g.state === AlertState.ALERT && g.lastValue != null
        ? [g.lastValue.count]
        : [],
    );
  }
  return entry.lastValues.map(v => v.count);
}

function attachPeaks(
  firings: Firing[],
  windows: AlertEvaluationEntry[],
  thresholdType: AlertThresholdType | undefined,
  endTime: Date,
) {
  const below = isBelowThreshold(thresholdType);
  for (const firing of firings) {
    const from = new Date(firing.firedAt).getTime();
    const to =
      firing.clearedAt != null
        ? new Date(firing.clearedAt).getTime()
        : endTime.getTime() + 1;
    const firingWindows = windows.filter(w => {
      const t = w.createdAt.getTime();
      return t >= from && t < to && conditionState(w) === AlertState.ALERT;
    });
    const values = firingWindows.flatMap(firingValues);
    if (values.length > 0) {
      firing.peakValue = values.reduce((a, b) =>
        below ? Math.min(a, b) : Math.max(a, b),
      );
    }
    const groups = new Set(
      firingWindows.flatMap(
        w =>
          w.groups
            ?.filter(g => g.state === AlertState.ALERT)
            .map(g => g.group) ?? [],
      ),
    );
    if (groups.size > 0) {
      firing.firingGroups = [...groups].slice(0, MAX_GROUPS_PER_ENTRY);
    }
  }
}

/** One evaluation window, trimmed for the model. */
export function compactEvaluation(entry: AlertEvaluationEntry) {
  const { notification, evaluation } = splitErrors(entry.errors);
  const newest = entry.lastValues.at(-1);
  const groups = entry.groups ?? [];
  const grouped = groups.length > 0;
  return {
    createdAt: entry.createdAt,
    state: conditionState(entry),
    ...(!grouped && newest != null && { value: newest.count }),
    ...(grouped && {
      groups: groups.slice(0, MAX_GROUPS_PER_ENTRY).map(g => ({
        group: g.group,
        state: g.state,
        ...(g.lastValue != null && { value: g.lastValue.count }),
      })),
      groupsTotal: entry.groupsTotal,
    }),
    ...(notification.length > 0 && {
      notificationError: notification[0].message,
    }),
    ...(evaluation.length > 0 && {
      evaluationError: `${evaluation[0].type}: ${evaluation[0].message}`,
    }),
  };
}

/** The newest evaluations, as the detail view shows them without a range. */
export async function getRecentEvaluations(target: AlertHistoryTarget) {
  const endTime = new Date();
  // One extra interval so the newest window (up to one interval old) still
  // leaves room for MAX_HISTORY_ENTRIES windows.
  const lookbackMs =
    (MAX_HISTORY_ENTRIES + 1) *
    ALERT_INTERVAL_TO_MINUTES[target.interval] *
    60 *
    1000;
  const page = await getAlertEvaluations({
    alertId: target.alertId,
    interval: target.interval,
    limit: MAX_HISTORY_ENTRIES,
    startTime: new Date(endTime.getTime() - lookbackMs),
    endTime,
  });
  return page.data.map(compactEvaluation);
}

/** Firings, error counts and the newest evaluations for one alert over a range. */
export async function getAlertRangeHistory(
  target: AlertHistoryTarget,
  range: AlertHistoryRange,
) {
  const [firings, { windows, pages, coveredFrom }] = await Promise.all([
    getFirings(target, range),
    collectEvaluations(target, range),
  ]);
  attachPeaks(firings, windows, target.thresholdType, range.endTime);

  const notificationErrors = windows.flatMap(w =>
    splitErrors(w.errors).notification.map(e => ({
      evaluationAt: w.createdAt,
      state: conditionState(w),
      message: e.message,
    })),
  );
  const evaluationErrorCount = windows.filter(
    w => splitErrors(w.errors).evaluation.length > 0,
  ).length;

  const output = {
    ...summarizeFirings(firings),
    firings: firings.slice(0, MAX_FIRINGS),
    ...(firings.length > MAX_FIRINGS && {
      firingsTruncated: true,
      firingsHint: `Showing the first ${MAX_FIRINGS} of ${firings.length} firings. Narrow startTime/endTime to see the rest.`,
    }),
    evaluationsScanned: windows.length,
    ...(coveredFrom != null && {
      evaluationsTruncated: true,
      evaluationsHint: `Peak values and error counts cover evaluations from ${coveredFrom.toISOString()} on. Firing times cover the whole range.`,
    }),
    ...(notificationErrors.length > 0 && {
      notificationErrorCount: notificationErrors.length,
      notificationErrors: notificationErrors.slice(0, MAX_NOTIFICATION_ERRORS),
    }),
    ...(evaluationErrorCount > 0 && { evaluationErrorCount }),
    history: windows.slice(0, MAX_HISTORY_ENTRIES).map(compactEvaluation),
  };

  return {
    output,
    stats: {
      pages,
      evaluationsScanned: windows.length,
      evaluationsTruncated: coveredFrom != null,
      firingCount: firings.length,
      notificationErrorCount: notificationErrors.length,
      evaluationErrorCount,
    },
  };
}
