import { useMemo } from 'react';

import { useStableCallback } from '@/hooks/useStableCallback';

import {
  orderByClauseChange,
  resolveSearchClauses,
  type SearchClauseInputs,
  selectClauseChange,
} from './searchClauses';

type SearchClauseChange = { select?: string; orderBy: string };

/**
 * The search page's SELECT and ORDER BY as the Columns and Sort editors see
 * them, and what the form should hold once an editor applies a change.
 */
export function useSearchClauses({
  select,
  orderBy,
  savedSelect,
  savedOrderBy,
  sourceDefaultSelect,
  sourceDefaultOrderBy,
  onChange,
}: SearchClauseInputs & {
  /** Write the changed clauses to the search form and run the search. */
  onChange: (change: SearchClauseChange) => void;
}) {
  const inputs = useMemo<SearchClauseInputs>(
    () => ({
      select,
      orderBy,
      savedSelect,
      savedOrderBy,
      sourceDefaultSelect,
      sourceDefaultOrderBy,
    }),
    [
      select,
      orderBy,
      savedSelect,
      savedOrderBy,
      sourceDefaultSelect,
      sourceDefaultOrderBy,
    ],
  );

  const applySelect = useStableCallback((applied: string) =>
    onChange(selectClauseChange(applied, inputs)),
  );
  const applyOrderBy = useStableCallback((applied: string) =>
    onChange(orderByClauseChange(applied, inputs)),
  );

  return useMemo(
    () => ({ ...resolveSearchClauses(inputs), applySelect, applyOrderBy }),
    [inputs, applySelect, applyOrderBy],
  );
}

export type SearchClauses = ReturnType<typeof useSearchClauses>;
