import { renderHook } from '@testing-library/react';

import { useSearchClauses } from '@/components/SearchResultsToolbar/useSearchClauses';

type Props = Omit<Parameters<typeof useSearchClauses>[0], 'onChange'>;

const savedSearchProps: Props = {
  select: 'Body',
  orderBy: 'Timestamp DESC',
  savedSelect: 'Timestamp, Body',
  savedOrderBy: 'Body DESC',
  sourceDefaultSelect: 'Timestamp, ServiceName, Body',
  sourceDefaultOrderBy: 'Timestamp DESC',
};

function renderClauses(initialProps: Props) {
  const onChange = jest.fn();
  const hook = renderHook(
    (props: Props) => useSearchClauses({ ...props, onChange }),
    { initialProps },
  );
  return { ...hook, onChange };
}

describe('useSearchClauses', () => {
  it('gives the editors the clauses in effect and their defaults', () => {
    const { result } = renderClauses(savedSearchProps);

    expect(result.current.select).toEqual({
      value: 'Body',
      defaultValue: 'Timestamp, Body',
      unset: false,
    });
    expect(result.current.orderBy).toEqual({
      value: 'Timestamp DESC',
      defaultValue: 'Body DESC',
      unset: false,
    });
  });

  it('reports both clauses when the columns are applied', () => {
    const { result, onChange } = renderClauses(savedSearchProps);

    result.current.applySelect('Timestamp, Body');

    expect(onChange).toHaveBeenCalledWith({
      select: 'Timestamp, Body',
      orderBy: 'Timestamp DESC',
    });
  });

  it('reports only the sort when the sort is applied', () => {
    const { result, onChange } = renderClauses(savedSearchProps);

    result.current.applyOrderBy('Body DESC');

    expect(onChange).toHaveBeenCalledWith({ orderBy: 'Body DESC' });
  });

  it('applies against the latest form values', () => {
    const { result, rerender, onChange } = renderClauses(savedSearchProps);
    const { applySelect } = result.current;

    // The source changed, so the page no longer passes the saved clauses.
    rerender({
      select: '',
      orderBy: '',
      sourceDefaultSelect: 'Timestamp, SpanName',
      sourceDefaultOrderBy: 'Timestamp DESC',
    });
    applySelect('Timestamp, SpanName');

    expect(onChange).toHaveBeenCalledWith({ select: '', orderBy: '' });
  });

  // The page memoizes the editors on this object so a where keystroke does
  // not hand the results table a new toolbar element.
  it('keeps its identity while the clauses are unchanged', () => {
    const { result, rerender } = renderClauses(savedSearchProps);
    const first = result.current;

    rerender({ ...savedSearchProps });
    expect(result.current).toBe(first);

    rerender({ ...savedSearchProps, select: 'Timestamp' });
    expect(result.current).not.toBe(first);
    expect(result.current.applySelect).toBe(first.applySelect);
  });
});
