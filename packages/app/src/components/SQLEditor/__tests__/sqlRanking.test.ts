import type { Completion } from '@codemirror/autocomplete';

import {
  COLUMNS,
  complete,
  completionResult,
  RAW,
  WHERE,
} from '@/components/SQLEditor/__tests__/sqlCompletionHarness';

/** The shared completions minus labels that would compete with the case. */
const without = (...labels: string[]) =>
  WHERE.filter(c => !labels.includes(c.label));

describe('SQL: ranking', () => {
  describe('first suggestion in the WHERE input', () => {
    it.each([
      ['Ser|', 'ServiceName'],
      ['Servi|', 'ServiceName'],
      ['servicen|', 'ServiceName'],
      ['SevT|', 'SeverityText'],
      ['Bod|', 'Body'],
      ['Body LIKE "x" AND sev|', 'SeverityText'],
      ['count(Ser|', 'ServiceName'],
      ['CASE WHEN Ser|', 'ServiceName'],
      ['toString(Ser|)', 'ServiceName'],
      ['match(Bod|', 'Body'],
      ['lower(Servi|)', 'ServiceName'],
      ['toStartOfInterval(TimestampT|', 'TimestampTime'],
      ['CAST(Dura|', 'Duration'],
      ['(Servi|', 'ServiceName'],
      ['NOT Servi|', 'ServiceName'],
      ['Duration>100 AND StatusC|', 'StatusCode'],
      ['ServiceName=Servi|', 'ServiceName'],
      ["ServiceName = 'a'\n  AND SeverityT|", 'SeverityText'],
      ['$__filter($service) AND Servi|', 'ServiceName'],
      ['ServiceName IN ($service) AND Dura|', 'Duration'],
      ['toStartOfInt|', 'toStartOfInterval'],
      ['toStartOfInterval(Timestamp, toIntervalMin|', 'toIntervalMinute'],
    ])('%j → %j', async (input, expected) => {
      expect((await complete(input)).labels[0]).toBe(expected);
    });

    it('ranks a column above functions that start with the same letters', async () => {
      const fewFunctions = WHERE.filter(
        c =>
          c.type !== 'function' ||
          c.label.startsWith('$') ||
          ['count', 'lower', 'toString'].includes(c.label),
      );
      expect((await complete('ser|', fewFunctions)).labels[0]).toBe(
        'ServiceName',
      );
    });

    it('ranks TraceId first for Trace', async () => {
      expect((await complete('Trace|', without('TraceFlags'))).labels[0]).toBe(
        'TraceId',
      );
    });

    it('offers both severity columns for Sev', async () => {
      const { labels } = await complete('Sev|');
      expect(labels.slice(0, 2).sort()).toEqual([
        'SeverityNumber',
        'SeverityText',
      ]);
    });

    it('offers the timestamp columns before functions for Time', async () => {
      const { labels } = await complete('Time|');
      expect(labels.slice(0, 2)).toEqual(['Timestamp', 'TimestampTime']);
    });
  });

  describe('an exactly typed identifier ranks first', () => {
    const contexts = [
      (id: string) => `${id}|`,
      (id: string) => `Body = 'x' AND ${id}|`,
      (id: string) => `lower(${id}|)`,
      (id: string) => `SeverityText = 'it''s'\nAND ${id}| = 1`,
    ];

    // Every WHERE keyword and ClickHouse function is in the list, so a column
    // named like one (`Timestamp`, `Duration`) is covered.
    it.each(COLUMNS.filter(id => !/[[`]/.test(id)))('%s', async id => {
      for (const context of contexts) {
        expect([context(id), (await complete(context(id))).labels[0]]).toEqual([
          context(id),
          id,
        ]);
      }
    });
  });

  describe('Ctrl+Space right after a whole subscript', () => {
    const contexts = [
      (id: string) => `${id}|`,
      (id: string) => `Body = 'x' AND ${id}|`,
      (id: string) => `lower(${id}|)`,
      (id: string) => `SeverityText = 'it''s'\nAND ${id}| = 1`,
    ];

    it.each([
      "ResourceAttributes['service.name']",
      "ResourceAttributes['service.namespace']",
      "ResourceAttributes['host.name']",
      "LogAttributes['http.status_code']",
      "LogAttributes['http.status']",
      "LogAttributes['x-forwarded-for']",
    ])('%s', async id => {
      for (const context of contexts) {
        expect([context(id), (await complete(context(id))).labels[0]]).toEqual([
          context(id),
          id,
        ]);
      }
    });
  });

  describe('keywords and functions', () => {
    it.each([
      ['Body ILI|', 'ILIKE'],
      ['Duration BETW|', 'BETWEEN'],
      ['Timestamp DES|', 'DESC'],
      ["ServiceName = 'a' AN|", 'AND'],
      ["ServiceName = 'a' O|", 'OR'],
      ['Body LIK|', 'LIKE'],
      ['Body is nul|', 'NULL'],
      ['Body IS NOT nul|', 'NULL'],
      ['Body i|s', 'IS'],
    ])('%j → first %j', async (input, expected) => {
      expect((await complete(input)).labels[0]).toBe(expected);
    });

    it.each([
      ['Ser|vice', 'ServiceName|'],
      ['lower(Bo|) = 1', 'lower(Body|) = 1'],
      ['toStartOfInt|', 'toStartOfInterval(|'],
      ['lower(Bod|)', 'lower(Body|)'],
      ["match(Bod|, '^err')", "match(Body|, '^err')"],
      ["Body ILI| '%x%'", "Body ILIKE| '%x%'"],
      ["ServiceName = 'a' AN|", "ServiceName = 'a' AND|"],
      ['Timestamp des|', 'Timestamp DESC|'],
      ['Servi| = 1 AND Duration > 5', 'ServiceName| = 1 AND Duration > 5'],
      ['Serv|Name = 1', 'ServiceName| = 1'],
      [
        'ServiceName, count() GROUP BY Serv|',
        'ServiceName, count() GROUP BY ServiceName|',
      ],
      // A keyword typed in lowercase is offered under that spelling, so it
      // ranks above functions that merely start with it.
      ["ServiceName = 'a' an|", "ServiceName = 'a' AND|"],
      ["ServiceName = 'a' or|", "ServiceName = 'a' OR|"],
      ["ServiceName not in| ('a')", "ServiceName not IN| ('a')"],
      ["Body lik| '%x%'", "Body LIKE| '%x%'"],
    ])('%j becomes %j', async (input, expected) => {
      expect((await complete(input)).accept()).toBe(expected);
    });
  });

  describe('raw SQL', () => {
    it.each([
      ['SELECT Servi|', 'SELECT ServiceName|'],
      [
        'SELECT count(), Servi| FROM otel_logs',
        'SELECT count(), ServiceName| FROM otel_logs',
      ],
      ['SELECT * FROM otel_l|', 'SELECT * FROM otel_logs|'],
      ['SELECT * FROM default.ot|', 'SELECT * FROM default.otel_logs|'],
      ['SELECT * FRO|', 'SELECT * FROM|'],
      ['SELECT * FROM otel_logs WHER|', 'SELECT * FROM otel_logs WHERE|'],
      [
        'SELECT toStartOfInterval(Timestamp, INTERVAL 1 minute) AS ts, count()\nFROM otel_logs\nWHERE SeverityT|\nGROUP BY ts',
        'SELECT toStartOfInterval(Timestamp, INTERVAL 1 minute) AS ts, count()\nFROM otel_logs\nWHERE SeverityText|\nGROUP BY ts',
      ],
      [
        'SELECT ServiceName AS svc, count() AS c\nFROM otel_logs\nGROUP BY Servi|',
        'SELECT ServiceName AS svc, count() AS c\nFROM otel_logs\nGROUP BY ServiceName|',
      ],
      [
        'SELECT ServiceName AS svc, Dura|',
        'SELECT ServiceName AS svc, Duration|',
      ],
      [
        'SELECT * FROM (SELECT Servi| FROM otel_logs)',
        'SELECT * FROM (SELECT ServiceName| FROM otel_logs)',
      ],
      ['WITH errors AS (SELECT Servi|', 'WITH errors AS (SELECT ServiceName|'],
      ['SELECT quantile(0.95)(Dura|)', 'SELECT quantile(0.95)(Duration|)'],
      ['SELECT uniqEx|', 'SELECT uniqExact(|'],
      [
        'SELECT count() FROM otel_logs WHERE $__timeF|',
        'SELECT count() FROM otel_logs WHERE $__timeFilter(|',
      ],
      [
        'SELECT count() FROM otel_logs ORDER BY Timestamp DES|',
        'SELECT count() FROM otel_logs ORDER BY Timestamp DESC|',
      ],
      [
        'SELECT count() FROM otel_logs GROUP BY ServiceName HAVI|',
        'SELECT count() FROM otel_logs GROUP BY ServiceName HAVING|',
      ],
      [
        'SELECT count() FROM otel_logs LIM|',
        'SELECT count() FROM otel_logs LIMIT|',
      ],
    ])('%j becomes %j', async (input, expected) => {
      expect((await complete(input, RAW)).accept()).toBe(expected);
    });
  });

  describe('dashboard variables', () => {
    it.each([['$sv|', '$svc']])('%j → first %j', async (input, expected) => {
      expect((await complete(input)).labels[0]).toBe(expected);
    });

    it.each([
      ['ServiceName IN ($ser|', 'ServiceName IN ($service|'],
      ['ServiceName IN ($ser|)', 'ServiceName IN ($service|)'],
      ['ServiceName IN (${ser|})', 'ServiceName IN (${service}|)'],
      [
        'ServiceName IN (${service:sq|})',
        'ServiceName IN (${service:sqlstring}|)',
      ],
      ['ServiceName IN (${svc:reg|ex})', 'ServiceName IN (${svc:regex}|)'],
      ["match(Body, '${service:re|')", "match(Body, '${service:regex}|')"],
      ["match(Body, '${service:re|}')", "match(Body, '${service:regex}|')"],
      ["Body LIKE '%$ser|%'", "Body LIKE '%$service|%'"],
      ["Body LIKE '%${ser|}%'", "Body LIKE '%${service}|%'"],
      ['$__timeF|', '$__timeFilter(|'],
      [
        "ServiceName = 'a' AND $__filter|",
        "ServiceName = 'a' AND $__filter($service)|",
      ],
    ])('%j becomes %j', async (input, expected) => {
      expect((await complete(input)).accept()).toBe(expected);
    });

    it.each([
      ['${svc:cs|}', '${svc:csv}', '${svc:csv}|'],
      [
        "Body LIKE '%${svc:re|}%'",
        '${svc:regex}',
        "Body LIKE '%${svc:regex}|%'",
      ],
      ["match(Body, '$sv|')", '$svc', "match(Body, '$svc|')"],
    ])('%j accepting %j becomes %j', async (input, label, expected) => {
      expect((await complete(input)).accept(label)).toBe(expected);
    });

    it('ranks the macro of the one variable first', async () => {
      expect(
        (await complete('$__fil|', without('$__filter($service)'))).labels[0],
      ).toBe('$__filter($svc)');
      expect(
        (await complete('$__fil|', without('$__filter($svc)'))).accept(),
      ).toBe('$__filter($service)|');
    });

    it('offers only variables for a bare $', async () => {
      const { labels } = await complete('ServiceName IN ($|)');
      expect(labels.length).toBeGreaterThan(0);
      expect(labels.every(l => l.startsWith('$'))).toBe(true);
    });
  });

  describe('a small completion list', () => {
    const SMALL: Completion[] = [
      { label: 'column1', type: 'variable' },
      { label: 'column2', type: 'variable' },
      { label: 'SELECT', type: 'keyword' },
      { label: 'count', type: 'function', apply: 'count(' },
    ];

    it.each([
      ['SELECT col|', ['column1', 'column2']],
      ['sel|', ['SELECT']],
      ['SELECT xyz|', []],
      ['SELECT count(*) AS total, col|', ['column1', 'column2']],
    ])('%j lists %j', async (input, expected) => {
      expect((await complete(input, SMALL)).labels).toEqual(expected);
    });

    it('lists every option on Ctrl+Space with nothing typed', async () => {
      expect([...(await complete('|', SMALL)).labels].sort()).toEqual(
        ['column1', 'column2', 'SELECT', 'count'].sort(),
      );
    });

    it('offers nothing with nothing typed and no Ctrl+Space', () => {
      expect(completionResult('|', { completions: SMALL })).toBeNull();
    });

    it.each([
      [
        'WHERE $__date|',
        [
          { label: '$__dateFilter', type: 'variable' },
          { label: 'column1', type: 'variable' },
        ],
        ['$__dateFilter'],
      ],
      [
        'WHERE {name:|',
        [
          { label: '{name:String}', type: 'variable' },
          { label: 'column1', type: 'variable' },
        ],
        ['{name:String}'],
      ],
    ])('%j lists %j', async (input, completions, expected) => {
      expect((await complete(input, completions)).labels).toEqual(expected);
    });

    it.each([
      ['SELECT col|umn1', { from: 7, to: 14 }],
      ['SELECT column1|', { from: 7, to: 14 }],
    ])('%j replaces the whole identifier', (input, range) => {
      const res = completionResult(input, { completions: SMALL });
      expect(res && { from: res.from, to: res.to }).toEqual(range);
    });
  });

  describe('known failures', () => {
    it.failing.each([
      ['SELECT countI|', 'SELECT countIf(|'],
      ['SELECT JSONExtractStr|', 'SELECT JSONExtractString(|'],
    ])('raw SQL: %j becomes %j', async (input, expected) => {
      expect((await complete(input, RAW)).accept()).toBe(expected);
    });
  });
});
