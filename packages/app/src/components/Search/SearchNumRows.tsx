import { formatDurationMs } from '@hyperdx/common-utils/dist/core/numberFormat';
import { ChartConfigWithDateRange } from '@hyperdx/common-utils/dist/types';
import { Text } from '@mantine/core';
import { keepPreviousData } from '@tanstack/react-query';

import { useExplainQuery } from '@/hooks/useExplainQuery';

type SearchNumRowsProps = {
  config: ChartConfigWithDateRange;
  enabled: boolean;
  searchElapsedMs: number | null;
  isSearching: boolean;
  isLiveTail?: boolean;
};

/** Rows scanned and elapsed time, e.g. `2,895 rows scanned · 216 ms`. */
export function SearchNumRows({
  config,
  enabled,
  searchElapsedMs,
  isSearching,
  isLiveTail = false,
}: SearchNumRowsProps) {
  const { data, isLoading, error } = useExplainQuery(config, {
    enabled,
    // Keep the previous row count on screen while a new EXPLAIN runs so the
    // "rows scanned" value doesn't flash a loading state on every live-tail
    // poll (each poll changes the dateRange, and thus the query key).
    placeholderData: keepPreviousData,
  });

  if (!enabled) {
    return null;
  }

  const numRows = data?.[0]?.rows;

  // During live tail we keep showing the last measured elapsed time and never
  // flash the "…" loading state, so the value doesn't flicker between polls.
  const showElapsedLoading = isSearching && !isLiveTail;
  const showElapsed = showElapsedLoading || searchElapsedMs != null;

  const parts: string[] = [];
  if (isLoading) {
    parts.push('… rows scanned');
  } else if (!error && numRows != null) {
    parts.push(`${Number(numRows).toLocaleString()} rows scanned`);
  }
  if (showElapsed) {
    parts.push(showElapsedLoading ? '…ms' : formatDurationMs(searchElapsedMs!));
  }

  if (parts.length === 0) {
    return null;
  }

  return (
    <>
      <Text size="xs" c="dimmed" aria-hidden>
        &middot;
      </Text>
      <Text size="xs" c="dimmed">
        {parts.join(' · ')}
      </Text>
    </>
  );
}
