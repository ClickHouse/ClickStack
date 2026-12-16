import { useMemo } from 'react';
import { tcFromSource } from '@hyperdx/common-utils/dist/core/metadata';
import { splitAndTrimWithBracket } from '@hyperdx/common-utils/dist/core/utils';
import { SourceKind } from '@hyperdx/common-utils/dist/types';

import { useTableMetadata } from '@/hooks/useMetadata';
import { useSource } from '@/source';

const implicitDateTimePrefixes = [
  'toStartOf',
  'toUnixTimestamp',
  'toDateTime',
  'Timestamp',
] as const;

function optimizeDefaultOrderBy(
  timestampExpr: string,
  displayedTimestampExpr: string | undefined,
  sortingKey: string | undefined,
) {
  const orderByArr: string[] = [];

  const timestampExprParts = splitAndTrimWithBracket(timestampExpr);
  const keys = splitAndTrimWithBracket(sortingKey ?? '');
  keys.push(...timestampExprParts);
  if (displayedTimestampExpr) {
    keys.push(displayedTimestampExpr.trim());
  }
  for (const key of keys) {
    if (
      !orderByArr.includes(key) &&
      (implicitDateTimePrefixes.some(v => key.startsWith(v)) ||
        timestampExprParts.includes(key) ||
        displayedTimestampExpr?.trim() === key)
    ) {
      orderByArr.push(key);
    }
  }

  return orderByArr.length > 1
    ? `(${orderByArr.join(', ')}) DESC`
    : `${orderByArr[0]} DESC`;
}

export function useDefaultOrderBy(sourceID: string | undefined | null) {
  const { data: source } = useSource({
    id: sourceID,
    kinds: [SourceKind.Log, SourceKind.Trace],
  });
  const { data: tableMetadata } = useTableMetadata(tcFromSource(source));

  // When source changes, make sure select and orderby fields are set to default
  return useMemo(() => {
    // If no source, return undefined so that the orderBy is not set incorrectly
    if (!source) return undefined;
    const trimmedOrderBy = source.orderByExpression?.trim();
    if (trimmedOrderBy) return trimmedOrderBy;
    return optimizeDefaultOrderBy(
      source?.timestampValueExpression ?? '',
      source.displayedTimestampValueExpression,
      tableMetadata?.sorting_key,
    );
  }, [source, tableMetadata]);
}
