import PQueue from '@esm2cjs/p-queue';
import {
  type AlertInterval,
  AlertThresholdType,
  type AlertTransition,
} from '@hyperdx/common-utils/dist/types';
import { ObjectId } from 'mongodb';

import {
  ALERT_HISTORY_QUERY_CONCURRENCY,
  getAlertTransitionsInRange,
} from '@/controllers/alertHistory';
import { AlertState } from '@/models/alert';

export type AlertHistoryRange = { startTime: Date; endTime: Date };

export type AlertHistoryTarget = {
  alertId: ObjectId;
  interval: AlertInterval;
  thresholdType?: AlertThresholdType;
};

export type Firing = {
  firedAt: string;
  /** Null when the alert was still firing at the end of the range. */
  clearedAt: string | null;
  /** The alert was already firing when the range opened; firedAt is the range start. */
  alreadyFiringAtStart?: true;
  peakValue?: number;
  firingGroups?: string[];
};

export type FiringSummary = {
  firedInRange: boolean;
  firingCount: number;
  firstFiredAt: string | null;
  lastClearedAt: string | null;
  firingAtStart?: true;
  firingAtEnd?: true;
};

/**
 * Pair ALERT/OK transitions into firings. getAlertTransitionsInRange ignores
 * ERROR rows, so a failed notification never splits or ends a firing.
 */
export function buildFirings(
  transitions: AlertTransition[],
  startTime: Date,
): Firing[] {
  const startIso = startTime.toISOString();
  const firings: Firing[] = [];
  for (const t of transitions) {
    const open = firings.at(-1);
    if (t.state === AlertState.ALERT) {
      // The carry-in marker is the only transition pinned to the range start
      // with a bucketStart equal to its createdAt.
      const carriedIn =
        firings.length === 0 &&
        t.createdAt === startIso &&
        t.bucketStart === startIso;
      firings.push({
        firedAt: t.createdAt,
        clearedAt: null,
        ...(carriedIn && { alreadyFiringAtStart: true as const }),
      });
    } else if (open != null && open.clearedAt == null) {
      open.clearedAt = t.createdAt;
    }
  }
  return firings;
}

export function summarizeFirings(firings: Firing[]): FiringSummary {
  const last = firings.at(-1);
  const cleared = firings.filter(f => f.clearedAt != null);
  return {
    firedInRange: firings.length > 0,
    firingCount: firings.length,
    firstFiredAt: firings[0]?.firedAt ?? null,
    lastClearedAt: cleared.at(-1)?.clearedAt ?? null,
    ...(firings[0]?.alreadyFiringAtStart && { firingAtStart: true as const }),
    ...(last != null &&
      last.clearedAt == null && { firingAtEnd: true as const }),
  };
}

export async function getFirings(
  { alertId, interval }: AlertHistoryTarget,
  range: AlertHistoryRange,
): Promise<Firing[]> {
  const transitions = await getAlertTransitionsInRange({
    alertId,
    interval,
    ...range,
  });
  return buildFirings(transitions, range.startTime);
}

/** Firing summaries for many alerts, keyed by alert ID. */
export async function getFiringSummaries(
  alerts: AlertHistoryTarget[],
  range: AlertHistoryRange,
): Promise<Map<string, FiringSummary>> {
  const queue = new PQueue({ concurrency: ALERT_HISTORY_QUERY_CONCURRENCY });
  const entries = await Promise.all(
    alerts.map(alert =>
      queue.add(async () => {
        const firings = await getFirings(alert, range);
        return [alert.alertId.toString(), summarizeFirings(firings)] as const;
      }),
    ),
  );
  return new Map(
    entries.filter(
      (e): e is readonly [string, FiringSummary] => e !== undefined,
    ),
  );
}
