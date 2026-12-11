import {
  buildSearchUrl,
  formatDroppedFiltersMessage,
  formatDroppedGroupByMessage,
} from '@/components/Search/utils';

describe('formatDroppedFiltersMessage', () => {
  it('agrees in number with the count', () => {
    expect(formatDroppedFiltersMessage(1)).toBe(
      "1 filter didn't apply to this source and was removed.",
    );
    expect(formatDroppedFiltersMessage(3)).toBe(
      "3 filters didn't apply to this source and were removed.",
    );
  });
});

describe('formatDroppedGroupByMessage', () => {
  it('names the dropped expressions', () => {
    expect(formatDroppedGroupByMessage(['ServiceName'])).toBe(
      "Group by ServiceName didn't apply to this source and was removed.",
    );
    expect(formatDroppedGroupByMessage(['ServiceName', 'SpanName'])).toBe(
      "Group by ServiceName, SpanName didn't apply to this source and were removed.",
    );
  });
});

describe('buildSearchUrl', () => {
  const base = {
    whereLanguage: 'sql' as const,
    searchedConfig: {
      select: 'Timestamp, Body',
      where: 'level:error',
      filters: [{ type: 'sql' as const, condition: "ServiceName = 'api'" }],
    },
    searchedSourceId: 'logs',
    searchedTimeRange: [new Date(1000), new Date(2000)] as [Date, Date],
    liveInterval: 900000,
  };
  const params = (url: string) => new URLSearchParams(url.split('?')[1]);

  it('searches the current source over the searched range, not live', () => {
    const url = buildSearchUrl({ ...base, where: "TraceId = 'abc'" });

    expect(url.startsWith('/search?')).toBe(true);
    expect(Object.fromEntries(params(url))).toEqual({
      whereLanguage: 'sql',
      from: '1000',
      to: '2000',
      isLive: 'false',
      liveInterval: '900000',
      select: 'Timestamp, Body',
      where: "TraceId = 'abc'",
      filters: JSON.stringify(base.searchedConfig.filters),
      source: 'logs',
    });
  });

  it('keeps the searched where clause when none is given', () => {
    const url = buildSearchUrl({ ...base, where: '' });

    expect(params(url).get('where')).toBe('level:error');
  });

  it('drops the select and filters when the link targets another source', () => {
    const url = buildSearchUrl({
      ...base,
      where: "TraceId = 'abc'",
      source: { id: 'traces' },
    });

    const query = params(url);
    expect(query.get('source')).toBe('traces');
    expect(query.get('where')).toBe("TraceId = 'abc'");
    expect(query.has('select')).toBe(false);
    expect(query.has('filters')).toBe(false);
  });

  it('treats a link to the searched source as the current source', () => {
    const url = buildSearchUrl({
      ...base,
      where: "TraceId = 'abc'",
      source: { id: 'logs' },
    });

    expect(params(url).get('select')).toBe('Timestamp, Body');
  });

  it('defaults the where language to SQL', () => {
    const url = buildSearchUrl({ ...base, where: '', whereLanguage: null });

    expect(params(url).get('whereLanguage')).toBe('sql');
  });
});
