import type { Completion } from '@codemirror/autocomplete';

import {
  fn,
  keyword,
  type,
  variable,
  VARIABLES,
} from '@/components/SQLEditor/__tests__/sqlCompletionHarness';

type Scenario = {
  name: string;
  before?: string;
  type: string;
  after?: string;
  target: string;
  result: string;
  /** For targets that only a short list keeps in the top 10 from the first key */
  completions?: Completion[];
};

const SHORT_LIST: Completion[] = [
  ...[
    'ServiceName',
    'SeverityText',
    'Body',
    'Timestamp',
    "ResourceAttributes['service.name']",
    "ResourceAttributes['k8s.pod.name']",
    "LogAttributes['x-forwarded-for']",
    "LogAttributes['http.status_code']",
    "LogAttributes['user agent']",
  ].map(variable),
  ...['AND', 'OR', 'NOT', 'LIKE', 'ILIKE', 'IN'].map(keyword),
  ...['count', 'lower', 'toString', 'match'].map(fn),
  ...VARIABLES.filter(v => v.label.includes('svc')),
];

const SCENARIOS: Scenario[] = [
  {
    name: 'a column from scratch',
    type: 'ServiceName',
    target: 'ServiceName',
    result: 'ServiceName|',
  },
  {
    name: 'a column after a string with an escaped quote',
    before: "Body = 'it''s' AND ",
    type: 'SeverityText',
    target: 'SeverityText',
    result: "Body = 'it''s' AND SeverityText|",
  },
  {
    name: 'a column between two conditions',
    before: "ServiceName = 'a' AND ",
    type: 'Sev',
    after: " AND Body = 'b'",
    target: 'SeverityText',
    result: "ServiceName = 'a' AND SeverityText| AND Body = 'b'",
  },
  {
    name: 'a column on a new line',
    before: "ServiceName = 'a'\nAND ",
    type: 'Sev',
    target: 'SeverityText',
    result: "ServiceName = 'a'\nAND SeverityText|",
  },
  {
    name: 'a function argument',
    before: 'lower(',
    type: 'Bod',
    after: ')',
    target: 'Body',
    result: 'lower(Body|)',
  },
  {
    name: 'a Map key with brackets and quotes auto-closed',
    type: "LogAttributes['x-forwarded-f",
    target: "LogAttributes['x-forwarded-for']",
    result: "LogAttributes['x-forwarded-for']|",
    completions: SHORT_LIST,
  },
  {
    name: 'a Map key retyped inside an existing subscript',
    before: "ResourceAttributes['",
    type: 'service.na',
    after: "'] = 'x'",
    target: "ResourceAttributes['service.name']",
    result: "ResourceAttributes['service.name']| = 'x'",
  },
  {
    name: 'a Map key typed with dots',
    type: 'ResourceAttributes.service',
    target: "ResourceAttributes['service.name']",
    result: "ResourceAttributes['service.name']|",
  },
  {
    name: 'a variable',
    before: 'ServiceName IN (',
    type: '$sv',
    after: ')',
    target: '$svc',
    result: 'ServiceName IN ($svc|)',
    completions: SHORT_LIST,
  },
  {
    name: 'a variable format inside a string',
    before: "match(Body, '",
    type: '${svc:re',
    after: "')",
    target: '${svc:regex}',
    result: "match(Body, '${svc:regex}|')",
  },
];

describe('SQL: typing', () => {
  // At every key `target` must be in the top 10, and accepting it at the end
  // must produce `result`.
  it.each(SCENARIOS)('$name', async ({ before = '', after = '', ...s }) => {
    const typed = await type(`${before}|${after}`, s.type, {
      completions: s.completions,
    });
    const misses = typed.steps
      .filter(step => !step.labels.slice(0, 10).includes(s.target))
      .map(step => step.text);
    expect(misses).toEqual([]);
    expect(typed.accept(s.target)).toBe(s.result);
  });

  describe('with auto-closed brackets', () => {
    it.each([
      ['|', 'Servi', 'ServiceName|'],
      ['|', 'lower(Servi', 'lower(ServiceName|)'],
      ['|', "ResourceAttributes['reg", "ResourceAttributes['cloud.region']|"],
      ['|', "LogAttributes['x-forwarded", "LogAttributes['x-forwarded-for']|"],
      ['|', 'ServiceName IN ($ser', 'ServiceName IN ($service|)'],
      [
        '|',
        'ServiceName IN (${service:sq',
        'ServiceName IN (${service:sqlstring}|)',
      ],
      ['|', "match(Body, '${service:re", "match(Body, '${service:regex}|')"],
      [
        "ServiceName = 'a' AND | AND Duration > 5",
        'SeverityT',
        "ServiceName = 'a' AND SeverityText| AND Duration > 5",
      ],
      ['|', 'ServiceNamex\b', 'ServiceName|'],
      ['|', 'Servo\b\bvi', 'ServiceName|'],
    ])('%j + %j becomes %j', async (input, keys, expected) => {
      expect((await type(input, keys)).accept()).toBe(expected);
    });

    it.each([
      ['CASE WHEN |', 'Sev', 'SeverityText', 'CASE WHEN SeverityText|'],
      [
        "Body = 'x' -- note\n|",
        'Sev',
        'SeverityText',
        "Body = 'x' -- note\nSeverityText|",
      ],
      ["Body IN ('a', |)", 'Ser', 'ServiceName', "Body IN ('a', ServiceName|)"],
      [
        '|',
        "LogAttributes['a]b",
        "LogAttributes['a]b']",
        "LogAttributes['a]b']|",
      ],
      [
        '|',
        'LogAttributes.it',
        "LogAttributes['it\\'s']",
        "LogAttributes['it\\'s']|",
      ],
      [
        "x = '' AND |",
        "LogAttributes['user ag",
        "LogAttributes['user agent']",
        "x = '' AND LogAttributes['user agent']|",
      ],
    ])(
      '%j + %j accepting %j becomes %j',
      async (input, keys, label, expected) => {
        expect((await type(input, keys)).accept(label)).toBe(expected);
      },
    );
  });

  describe('finished words', () => {
    // Enter accepts the selected completion in the raw SQL editor, so a list
    // that opens on a finished word must not rewrite it.
    it.each([
      ['SELECT count() ', 'from'],
      ['SELECT count() FROM otel_logs WHERE Duration > 5 ', 'and'],
      ['SELECT count() FROM otel_logs WHERE Duration > 5 ', 'or'],
      ['SELECT count() FROM otel_logs ORDER BY Timestamp ', 'asc'],
      ['SELECT count() FROM otel_logs GROUP ', 'by'],
      ['SELECT count() ', 'as'],
      ['SELECT count() FROM otel_logs LIMIT ', '10'],
      ['SELECT count() FROM otel_logs WHERE Duration > ', '64'],
    ])('raw SQL: %j + %j then Enter keeps the word', async (before, word) => {
      const typed = await type(`${before}|`, word, { raw: true });
      expect(typed.accept()?.toLowerCase()).toBe(
        `${before}${word}|`.toLowerCase(),
      );
    });
  });

  describe('known failures', () => {
    // Words that are not keywords still fuzzy-match a function, which Enter
    // then accepts in the raw SQL editor.
    it.failing.each([
      ["SELECT count() FROM otel_logs WHERE LogAttributes['error'] = ", 'true'],
      [
        "SELECT count() FROM otel_logs WHERE LogAttributes['error'] = ",
        'false',
      ],
      ['SELECT CASE WHEN Duration > 5 THEN 1 ELSE 0 ', 'END'],
    ])('raw SQL: %j + %j then Enter keeps the word', async (before, word) => {
      const typed = await type(`${before}|`, word, { raw: true });
      expect(typed.accept()?.toLowerCase()).toBe(
        `${before}${word}|`.toLowerCase(),
      );
    });

    // CodeMirror does not reopen a list that a typo emptied when the typo is
    // deleted; this holds for every completion, not only Map keys.
    it.failing.each([
      [
        '|',
        "ResourceAttributes['regx\b",
        "ResourceAttributes['cloud.region']|",
      ],
      ['|', 'ResourceAttributes.regx\b', "ResourceAttributes['cloud.region']|"],
    ])('%j + %j becomes %j', async (input, keys, expected) => {
      expect((await type(input, keys)).accept()).toBe(expected);
    });

    // Debatable: `$` is also how a variable reference starts.
    it.failing(
      'does not offer variables after a regex end anchor',
      async () => {
        const { labels } = await type('|', "match(Body, 'timeout$");
        expect(labels).toEqual([]);
      },
    );
  });
});
