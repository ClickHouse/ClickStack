import { useEffect, useMemo } from 'react';
import {
  Field,
  TableConnection,
} from '@hyperdx/common-utils/dist/core/metadata';

import {
  ILanguageFormatter,
  useAutoCompleteOptions,
} from '@/hooks/useAutoCompleteOptions';

import type { ColumnValues } from './sqlCompletionSource';

// Fields are named by their dotted path, as `valueAtCursor` names the column
// in a comparison; the pair options built for Lucene aren't used here.
const dottedPathFormatter: ILanguageFormatter = {
  formatFieldValue: (f: Field) => f.path.join('.'),
  formatFieldLabel: (f: Field) => f.path.join('.'),
  formatKeyValPair: (key: string, value: string) => `${key}:${value}`,
};

/**
 * Looks up the values of the column compared at the cursor, with the same
 * per-field query (and cache) as the Lucene search input. Rendered only where
 * value completion is wanted, so other SQL editors don't run the query.
 */
export default function SqlValueCompletions({
  column,
  tableConnection,
  sourceId,
  dateRange,
  onValues,
}: {
  column: string | undefined;
  tableConnection?: TableConnection | TableConnection[];
  sourceId?: string;
  dateRange?: [Date, Date];
  onValues: (values: ColumnValues | null) => void;
}) {
  const fieldAtCursor = useMemo(
    () => ({ name: column ?? '', typedColon: false }),
    [column],
  );
  const { fieldValues } = useAutoCompleteOptions(dottedPathFormatter, {
    tableConnection,
    sourceId,
    dateRange,
    fieldAtCursor,
  });
  useEffect(() => {
    onValues(fieldValues);
  }, [fieldValues, onValues]);
  return null;
}
