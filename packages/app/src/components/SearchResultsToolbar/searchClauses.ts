import { orderByAfterSelectChange } from '@/utils';

export type SearchClauseInputs = {
  /** The search form's SELECT and ORDER BY. "" stands for the default. */
  select: string;
  orderBy: string;
  /** The loaded saved search's clauses, while the form is on its source. */
  savedSelect?: string | null;
  savedOrderBy?: string | null;
  sourceDefaultSelect?: string | null;
  sourceDefaultOrderBy?: string | null;
};

export type ClauseState = {
  /** The clause in effect: the form's, or the default while the form has "". */
  value: string;
  /** What "Reset to default" restores: the saved clause, else the source's. */
  defaultValue: string;
  /** The form has nothing for this clause, so the default is in use. */
  unset: boolean;
};

const resolveClause = (
  stored: string,
  saved: string | null | undefined,
  sourceDefault: string | null | undefined,
): ClauseState => {
  // `||`, not `??`: a saved search can store "", which means the source default.
  const defaultValue = saved || sourceDefault || '';
  return {
    value: stored || defaultValue,
    defaultValue,
    unset: stored.trim() === '',
  };
};

export const resolveSearchClauses = (inputs: SearchClauseInputs) => ({
  select: resolveClause(
    inputs.select,
    inputs.savedSelect,
    inputs.sourceDefaultSelect,
  ),
  orderBy: resolveClause(
    inputs.orderBy,
    inputs.savedOrderBy,
    inputs.sourceDefaultOrderBy,
  ),
});

/**
 * What the form stores for a clause the user applied.
 *
 * The source default is stored as "", so the search follows the source when
 * its default changes. A saved search's clause is stored as itself: the form
 * is what Save, Update, and tag edits write back, and a saved "" means the
 * source default, which would drop the saved clause.
 */
export const clauseToStore = (
  applied: string,
  saved: string | null | undefined,
  defaultValue: string,
): string => (applied.trim() === defaultValue.trim() ? saved || '' : applied);

/** The form values after the Columns editor applies a SELECT. */
export const selectClauseChange = (
  applied: string,
  inputs: SearchClauseInputs,
): { select: string; orderBy: string } => {
  const { select, orderBy } = resolveSearchClauses(inputs);
  return {
    select: clauseToStore(applied, inputs.savedSelect, select.defaultValue),
    orderBy: orderByAfterSelectChange({
      prevSelect: select.value,
      nextSelect: applied,
      orderBy: inputs.orderBy,
      fallbackOrderBy: orderBy.defaultValue,
      sourceOrderBy: inputs.sourceDefaultOrderBy ?? '',
    }),
  };
};

/** The form values after the Sort editor applies an ORDER BY. */
export const orderByClauseChange = (
  applied: string,
  inputs: SearchClauseInputs,
): { orderBy: string } => ({
  orderBy: clauseToStore(
    applied,
    inputs.savedOrderBy,
    resolveSearchClauses(inputs).orderBy.defaultValue,
  ),
});
