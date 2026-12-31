import {
  buildChartUrl,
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

describe('buildChartUrl', () => {
  const base = {
    searchedConfig: {
      where: "SeverityText = 'error'",
      whereLanguage: 'sql' as const,
    },
    searchedSourceId: 'logs',
    searchedTimeRange: [new Date(1000), new Date(2000)] as [Date, Date],
  };
  const params = (url: string) => new URLSearchParams(url.split('?')[1]);
  // URLSearchParams decodes the query string's layer; the parser decodes its own.
  const chartConfig = (url: string) =>
    JSON.parse(decodeURIComponent(params(url).get('config')!));

  it('charts a count grouped by the property within the search', () => {
    const url = buildChartUrl({
      ...base,
      aggFn: 'count',
      valueExpression: '',
      groupBy: ["LogAttributes['http.method']"],
    });

    expect(url.startsWith('/chart?')).toBe(true);
    expect(params(url).get('from')).toBe('1000');
    expect(params(url).get('to')).toBe('2000');
    expect(chartConfig(url)).toEqual({
      name: '',
      source: 'logs',
      select: [
        {
          aggFn: 'count',
          aggCondition: "SeverityText = 'error'",
          aggConditionLanguage: 'sql',
          valueExpression: '',
        },
      ],
      where: '',
      whereLanguage: 'lucene',
      groupBy: "LogAttributes['http.method']",
      displayType: 'line',
      granularity: 'auto',
      alignDateRangeToGranularity: true,
    });
  });

  it('charts an aggregate of the property without grouping', () => {
    const config = chartConfig(
      buildChartUrl({
        ...base,
        aggFn: 'avg',
        valueExpression: 'Duration',
        groupBy: [],
      }),
    );

    expect(config.select[0]).toMatchObject({
      aggFn: 'avg',
      valueExpression: 'Duration',
    });
    expect(config.groupBy).toBe('');
  });

  it('encodes the config the way the chart explorer writes it', () => {
    const url = buildChartUrl({
      ...base,
      aggFn: 'count',
      valueExpression: '',
      groupBy: ['ServiceName'],
    });

    // Only %XX sequences reach the URL, so chat clients keep the link whole.
    expect(params(url).get('config')).toMatch(/^%7B/);
    expect(url).not.toMatch(/[{}[\]"+ ]/);
  });

  it('drops the where clause when charting another source', () => {
    const config = chartConfig(
      buildChartUrl({
        ...base,
        aggFn: 'count',
        valueExpression: '',
        groupBy: ['ServiceName'],
        source: { id: 'traces' },
      }),
    );

    expect(config.source).toBe('traces');
    expect(config.select[0]).toMatchObject({
      aggCondition: '',
      aggConditionLanguage: 'lucene',
    });
  });

  it('keeps the where clause for the searched source', () => {
    const config = chartConfig(
      buildChartUrl({
        ...base,
        aggFn: 'count',
        valueExpression: '',
        groupBy: ['ServiceName'],
        source: { id: 'logs' },
      }),
    );

    expect(config.select[0].aggCondition).toBe("SeverityText = 'error'");
  });

  describe('sidebar filters', () => {
    const chartWith = (
      searchedConfig: Parameters<typeof buildChartUrl>[0]['searchedConfig'],
    ) =>
      chartConfig(
        buildChartUrl({
          ...base,
          searchedConfig,
          aggFn: 'count',
          valueExpression: '',
          groupBy: ['ServiceName'],
        }),
      );
    const serviceFilter = {
      type: 'sql' as const,
      condition: "ServiceName IN ('checkout')",
    };

    it('folds SQL filters into a SQL where clause on the series', () => {
      const config = chartWith({
        where: "SeverityText = 'error'",
        whereLanguage: 'sql',
        filters: [
          serviceFilter,
          { type: 'sql_ast', operator: '>', left: 'Duration', right: '100' },
        ],
      });

      expect(config.select[0]).toMatchObject({
        aggCondition:
          "(SeverityText = 'error') AND (ServiceName IN ('checkout')) AND (Duration > 100)",
        aggConditionLanguage: 'sql',
      });
      expect(config.where).toBe('');
    });

    it('puts SQL filters on the series as SQL when there is no where clause', () => {
      const config = chartWith({
        where: '',
        whereLanguage: 'lucene',
        filters: [serviceFilter],
      });

      expect(config.select[0]).toMatchObject({
        aggCondition: "ServiceName IN ('checkout')",
        aggConditionLanguage: 'sql',
      });
      expect(config.where).toBe('');
    });

    it('keeps a Lucene where clause on the series and SQL filters on the chart', () => {
      const config = chartWith({
        where: 'level:error',
        whereLanguage: 'lucene',
        filters: [serviceFilter, { type: 'sql', condition: '  ' }],
      });

      expect(config.select[0]).toMatchObject({
        aggCondition: 'level:error',
        aggConditionLanguage: 'lucene',
      });
      expect(config.where).toBe("ServiceName IN ('checkout')");
      expect(config.whereLanguage).toBe('sql');
    });

    it('drops filters when charting another source', () => {
      const config = chartConfig(
        buildChartUrl({
          ...base,
          searchedConfig: { ...base.searchedConfig, filters: [serviceFilter] },
          aggFn: 'count',
          valueExpression: '',
          groupBy: ['ServiceName'],
          source: { id: 'traces' },
        }),
      );

      expect(config.select[0].aggCondition).toBe('');
      expect(config.where).toBe('');
    });
  });

  describe('extra condition', () => {
    const numeric = "toFloat64OrNull(LogAttributes['latency']) IS NOT NULL";
    const chartWith = (
      overrides: Partial<Parameters<typeof buildChartUrl>[0]>,
    ) =>
      chartConfig(
        buildChartUrl({
          ...base,
          aggFn: 'avg',
          valueExpression: "LogAttributes['latency']",
          groupBy: [],
          condition: numeric,
          ...overrides,
        }),
      );

    it('joins a SQL where clause on the series', () => {
      expect(chartWith({}).select[0]).toMatchObject({
        aggCondition: `(SeverityText = 'error') AND (${numeric})`,
        aggConditionLanguage: 'sql',
      });
    });

    it('goes to the chart-level where beside a Lucene where clause', () => {
      const config = chartWith({
        searchedConfig: { where: 'level:error', whereLanguage: 'lucene' },
      });

      expect(config.select[0].aggCondition).toBe('level:error');
      expect(config.where).toBe(numeric);
      expect(config.whereLanguage).toBe('sql');
    });

    it('applies when charting another source', () => {
      expect(chartWith({ source: { id: 'traces' } }).select[0]).toMatchObject({
        aggCondition: numeric,
        aggConditionLanguage: 'sql',
      });
    });
  });

  it('defaults the condition language to Lucene', () => {
    const config = chartConfig(
      buildChartUrl({
        ...base,
        searchedConfig: { where: null, whereLanguage: null },
        aggFn: 'count',
        valueExpression: '',
        groupBy: ['ServiceName'],
      }),
    );

    expect(config.select[0]).toMatchObject({
      aggCondition: '',
      aggConditionLanguage: 'lucene',
    });
  });
});
