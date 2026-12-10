import {
  clauseToStore,
  orderByClauseChange,
  resolveSearchClauses,
  type SearchClauseInputs,
  selectClauseChange,
} from '@/components/SearchResultsToolbar/searchClauses';

const SOURCE_SELECT = 'Timestamp, ServiceName, Body';
const SOURCE_ORDER_BY = 'Timestamp DESC';

const adHoc = (overrides: Partial<SearchClauseInputs> = {}) => ({
  select: '',
  orderBy: '',
  sourceDefaultSelect: SOURCE_SELECT,
  sourceDefaultOrderBy: SOURCE_ORDER_BY,
  ...overrides,
});

const savedSearch = (overrides: Partial<SearchClauseInputs> = {}) =>
  adHoc({
    select: 'Timestamp, Body',
    orderBy: 'Body DESC',
    savedSelect: 'Timestamp, Body',
    savedOrderBy: 'Body DESC',
    ...overrides,
  });

describe('resolveSearchClauses', () => {
  it('shows the source defaults for an empty ad-hoc search', () => {
    expect(resolveSearchClauses(adHoc())).toEqual({
      select: {
        value: SOURCE_SELECT,
        defaultValue: SOURCE_SELECT,
        unset: true,
      },
      orderBy: {
        value: SOURCE_ORDER_BY,
        defaultValue: SOURCE_ORDER_BY,
        unset: true,
      },
    });
  });

  it('shows the form clauses when they are set', () => {
    const { select, orderBy } = resolveSearchClauses(
      adHoc({ select: 'Body', orderBy: 'Body ASC' }),
    );
    expect(select).toEqual({
      value: 'Body',
      defaultValue: SOURCE_SELECT,
      unset: false,
    });
    expect(orderBy).toEqual({
      value: 'Body ASC',
      defaultValue: SOURCE_ORDER_BY,
      unset: false,
    });
  });

  it('defaults to the saved clauses on a saved search', () => {
    const { select, orderBy } = resolveSearchClauses(
      savedSearch({ select: '', orderBy: '' }),
    );
    expect(select).toEqual({
      value: 'Timestamp, Body',
      defaultValue: 'Timestamp, Body',
      unset: true,
    });
    expect(orderBy.defaultValue).toBe('Body DESC');
  });

  // Saved searches with select: "" exist, and the table runs the source
  // default for them. The editor has to show the same columns.
  it('falls through an empty saved clause to the source default', () => {
    const { select, orderBy } = resolveSearchClauses(
      savedSearch({
        select: '',
        orderBy: '',
        savedSelect: '',
        savedOrderBy: '',
      }),
    );
    expect(select.value).toBe(SOURCE_SELECT);
    expect(orderBy.value).toBe(SOURCE_ORDER_BY);
  });

  it('has nothing to show before the source has loaded', () => {
    expect(resolveSearchClauses({ select: '', orderBy: '' })).toEqual({
      select: { value: '', defaultValue: '', unset: true },
      orderBy: { value: '', defaultValue: '', unset: true },
    });
  });
});

describe('clauseToStore', () => {
  it('stores the source default as ""', () => {
    expect(clauseToStore(SOURCE_SELECT, undefined, SOURCE_SELECT)).toBe('');
    expect(clauseToStore(` ${SOURCE_SELECT}\n`, undefined, SOURCE_SELECT)).toBe(
      '',
    );
  });

  it('stores a custom clause as written', () => {
    expect(clauseToStore('Body', undefined, SOURCE_SELECT)).toBe('Body');
    expect(clauseToStore('Body', 'Timestamp, Body', 'Timestamp, Body')).toBe(
      'Body',
    );
  });

  // "" would be saved back by Save, Update, and tag edits, and a saved ""
  // means the source default.
  it('stores a saved clause as itself, never ""', () => {
    expect(
      clauseToStore('Timestamp, Body', 'Timestamp, Body', 'Timestamp, Body'),
    ).toBe('Timestamp, Body');
  });

  it('stores "" when the saved clause is empty and the source default applies', () => {
    expect(clauseToStore(SOURCE_SELECT, '', SOURCE_SELECT)).toBe('');
  });
});

describe('selectClauseChange', () => {
  it('keeps "" for an unchanged default and leaves the sort alone', () => {
    expect(selectClauseChange(SOURCE_SELECT, adHoc())).toEqual({
      select: '',
      orderBy: '',
    });
  });

  it('stores edited columns', () => {
    expect(selectClauseChange('Timestamp, Body', adHoc())).toEqual({
      select: 'Timestamp, Body',
      orderBy: '',
    });
  });

  it('goes back to "" when the columns are reset to the source default', () => {
    expect(
      selectClauseChange(
        SOURCE_SELECT,
        adHoc({ select: 'Body', orderBy: 'Body ASC' }),
      ),
    ).toEqual({ select: '', orderBy: 'Body ASC' });
  });

  it('keeps the saved clause on a saved search when nothing changed', () => {
    expect(selectClauseChange('Timestamp, Body', savedSearch())).toEqual({
      select: 'Timestamp, Body',
      orderBy: 'Body DESC',
    });
  });

  it('restores the saved clause on Reset to default, not ""', () => {
    expect(
      selectClauseChange(
        'Timestamp, Body',
        savedSearch({ select: 'Body', orderBy: 'Timestamp DESC' }),
      ),
    ).toEqual({ select: 'Timestamp, Body', orderBy: 'Timestamp DESC' });
  });

  it('uses the new source default after the source changes on a saved search', () => {
    // The page stops passing saved clauses once the dropdown leaves the saved
    // search's source.
    expect(
      selectClauseChange(
        'Timestamp, SpanName',
        adHoc({ sourceDefaultSelect: 'Timestamp, SpanName' }),
      ),
    ).toEqual({ select: '', orderBy: '' });
  });

  it('drops a sort on the alias of a removed column', () => {
    expect(
      selectClauseChange(
        'Timestamp',
        adHoc({
          select: 'Timestamp, upper(Body) AS message',
          orderBy: 'message DESC',
        }),
      ),
    ).toEqual({ select: 'Timestamp', orderBy: SOURCE_ORDER_BY });
  });

  it('keeps a sort on an alias the new SELECT still defines', () => {
    expect(
      selectClauseChange(
        'Timestamp, lower(Body) AS message',
        adHoc({
          select: 'Timestamp, upper(Body) AS message',
          orderBy: 'message DESC',
        }),
      ),
    ).toEqual({
      select: 'Timestamp, lower(Body) AS message',
      orderBy: 'message DESC',
    });
  });

  it('keeps a sort on an alias the default SELECT defines after Reset', () => {
    const defaultSelect = 'Timestamp, upper(Body) AS message';
    expect(
      selectClauseChange(
        defaultSelect,
        adHoc({
          select: 'Timestamp, lower(Body) AS message',
          orderBy: 'message DESC',
          sourceDefaultSelect: defaultSelect,
        }),
      ),
    ).toEqual({ select: '', orderBy: 'message DESC' });
  });

  it('strips the removed alias from a saved sort that is in use', () => {
    expect(
      selectClauseChange(
        'Timestamp',
        savedSearch({
          select: 'Timestamp, upper(Body) AS message',
          orderBy: '',
          savedSelect: 'Timestamp, upper(Body) AS message',
          savedOrderBy: 'message DESC, ServiceName ASC',
        }),
      ),
    ).toEqual({ select: 'Timestamp', orderBy: 'ServiceName ASC' });
  });
});

describe('orderByClauseChange', () => {
  it('stores the source default as ""', () => {
    expect(orderByClauseChange(SOURCE_ORDER_BY, adHoc())).toEqual({
      orderBy: '',
    });
  });

  it('stores a custom sort', () => {
    expect(orderByClauseChange('Body ASC', adHoc())).toEqual({
      orderBy: 'Body ASC',
    });
  });

  it('keeps the saved sort on a saved search', () => {
    expect(
      orderByClauseChange(
        'Body DESC',
        savedSearch({ orderBy: 'Timestamp DESC' }),
      ),
    ).toEqual({ orderBy: 'Body DESC' });
  });

  it('stores "" for the source default when the saved sort is empty', () => {
    expect(
      orderByClauseChange(SOURCE_ORDER_BY, savedSearch({ savedOrderBy: '' })),
    ).toEqual({ orderBy: '' });
  });
});
