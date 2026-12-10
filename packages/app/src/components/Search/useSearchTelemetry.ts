import { useEffect, useRef, useState } from 'react';

import { recordAction } from '@/utils/browserTelemetry';

export function useSearchTelemetry({
  isAnyQueryFetching,
  isLive,
  sourceId,
}: {
  isAnyQueryFetching: boolean;
  /** When true the hook suppresses recording and emission so live-tail
   * background refetches do not flood the metric. */
  isLive: boolean;
  sourceId: string | null;
}) {
  const searchStartTimeRef = useRef<number | null>(null);
  const wasFetchingRef = useRef(false);
  // Whether the in-flight cycle began as a live-tail refresh, captured on the
  // rising edge so a mid-cycle isLive flip can't change how it's treated.
  const cycleIsLiveRef = useRef(false);

  // Snapshot latency_ms and source_id together so a later sourceId change does
  // not cause the emission effect to re-fire with stale latency data. `emit`
  // records whether this cycle should be reported to telemetry (user-initiated
  // searches only); latency is still surfaced for display in every case.
  const [completedSearch, setCompletedSearch] = useState<{
    latency_ms: number;
    source_id: string;
    emit: boolean;
  } | null>(null);

  useEffect(() => {
    if (isAnyQueryFetching) {
      // Start the timer once per fetch cycle (for live tail too — we display
      // its elapsed time, we just don't emit telemetry for it).
      if (!wasFetchingRef.current) {
        searchStartTimeRef.current = performance.now();
        cycleIsLiveRef.current = isLive;
        // Only blank the displayed timer for user-initiated searches. During
        // live tail we keep the previous value so it doesn't flicker between
        // background refreshes.
        if (!isLive) {
          setCompletedSearch(null);
        }
      }
      wasFetchingRef.current = true;
    } else {
      if (searchStartTimeRef.current != null) {
        setCompletedSearch({
          latency_ms: Math.round(
            performance.now() - searchStartTimeRef.current,
          ),
          source_id: sourceId ?? '',
          emit: !cycleIsLiveRef.current,
        });
        searchStartTimeRef.current = null;
      }
      wasFetchingRef.current = false;
    }
  }, [isAnyQueryFetching, isLive, sourceId]);

  // completedSearch is the only dep here — sourceId was snapshotted at
  // completion time so changing source after a finished search does not
  // re-emit the previous run's latency against the new source. Live-tail
  // cycles are recorded for display but flagged emit=false so they never flood
  // telemetry.
  useEffect(() => {
    if (completedSearch == null || !completedSearch.emit) return;
    recordAction('search executed', {
      latency_ms: completedSearch.latency_ms,
      source_id: completedSearch.source_id,
    });
  }, [completedSearch]);

  return { searchElapsedMs: completedSearch?.latency_ms ?? null };
}
