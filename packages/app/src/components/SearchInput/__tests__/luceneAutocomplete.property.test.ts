import {
  escapeLuceneField,
  escapeLucenePhrase,
} from '@hyperdx/common-utils/dist/core/utils';

import {
  parseSuggestions,
  suggestAtCursor,
} from '@/components/SearchInput/luceneSuggest';
import {
  applySuggestion,
  getTermAtCursor,
} from '@/components/SearchInput/luceneTerm';

/** Seeded so a failure reproduces; the seed is part of every message. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rand = ReturnType<typeof rng>;
const pick = <T>(r: Rand, xs: readonly T[]): T =>
  xs[Math.floor(r() * xs.length)];
const int = (r: Rand, n: number) => Math.floor(r() * n);

const FIELDS = [
  'ServiceName',
  'SeverityText',
  'Body',
  'level',
  'ResourceAttributes.service.name',
  'LogAttributes.http.url',
  'LogAttributes.x-request-id',
  'LogAttributes.weird:key',
  'LogAttributes.a b',
  'LogAttributes.(paren)',
];
const VALUES = [
  'Warning',
  'WARNING',
  'frontend',
  'frontend-proxy',
  'checkout',
  'error',
  'GET /api/cart',
  'https://example.com:8080/a?b=c',
  'say "hi"',
  'C:\\path\\to',
  'a(b)c',
  'ünïcödé 🚀',
  '',
  'x'.repeat(80),
];
const PAIRS = FIELDS.flatMap(f =>
  VALUES.map(v => `${escapeLuceneField(f)}:"${escapeLucenePhrase(v)}"`),
);
const OPTION_VALUES = [...FIELDS.map(escapeLuceneField), ...PAIRS];
const OPTIONS = parseSuggestions(
  OPTION_VALUES.map(value => ({ value, label: value })),
);

/** Random query text, including unbalanced quotes, parens and escapes. */
function randomQuery(r: Rand) {
  const pieces = [
    ...OPTION_VALUES,
    'AND',
    'OR',
    'NOT',
    '"',
    '(',
    ')',
    '-',
    ':',
    '\\',
    '*',
    'foo',
    'a:b',
    '"un closed',
    ' ',
    '  ',
    '\n',
    '\t',
  ];
  let q = '';
  const n = int(r, 8);
  for (let i = 0; i < n; i++) q += pick(r, pieces) + (r() < 0.6 ? ' ' : '');
  return q;
}

/** Text around a term that cannot merge into it: balanced and whitespace-separated. */
function randomContext(r: Rand) {
  const pieces = [
    'SeverityText:"error"',
    'Body:"a b c"',
    'foo',
    'AND',
    'OR',
    'NOT',
    '(level:"x" OR level:"y")',
    'duration:>100',
    'Body:"say \\"hi\\""',
  ];
  return Array.from({ length: int(r, 3) }, () => pick(r, pieces)).join(
    pick(r, [' ', '  ', '\n', '\t']),
  );
}

const ITERATIONS = 3000;

describe('Lucene autocomplete properties', () => {
  it('the term sits at its offsets, next to the cursor', () => {
    const failures: string[] = [];
    for (let seed = 0; seed < ITERATIONS; seed++) {
      const r = rng(seed);
      const value = randomQuery(r);
      const cursor = int(r, value.length + 1);
      const term = getTermAtCursor(value, cursor);
      const where = `seed ${seed}: ${JSON.stringify(value)} @${cursor}`;
      // Only the operators and parens the term was stripped of may lie
      // between it and the cursor.
      const before = value.slice(Math.min(cursor, term.from), term.from);
      const after = value.slice(term.to, Math.max(cursor, term.to));
      if (value.slice(term.from, term.to) !== term.text) {
        failures.push(`${where}: text not at ${term.from}-${term.to}`);
      } else if (!/^[-+!(]*$/.test(before) || !/^\)*$/.test(after)) {
        failures.push(`${where}: cursor outside ${term.from}-${term.to}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('accepting changes nothing outside the term but an abandoned quote', () => {
    const failures: string[] = [];
    for (let seed = 0; seed < ITERATIONS; seed++) {
      const r = rng(seed);
      const value = randomQuery(r);
      const cursor = int(r, value.length + 1);
      const { term } = suggestAtCursor(value, cursor, OPTIONS);
      const where = `seed ${seed}: ${JSON.stringify(value)} @${cursor}`;
      if (value.slice(term.from, term.to) !== term.text) {
        failures.push(`${where}: bad term range ${term.from}-${term.to}`);
        continue;
      }
      const insert = pick(r, OPTION_VALUES);
      const res = applySuggestion(value, term, insert);
      // The only text outside the term that may change: a `"` closing an
      // abandoned phrase before it.
      const close = term.closePhraseAt;
      const expected =
        close == null
          ? value.slice(0, term.from)
          : `${value.slice(0, close)}"${value.slice(close, term.from)}`;
      if (
        res.value !== expected + insert + value.slice(term.to) ||
        res.cursor !== expected.length + insert.length
      ) {
        failures.push(`${where}: accept touched text outside the term`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('never returns an option twice or one outside the list', () => {
    const failures: string[] = [];
    const known = new Set(OPTION_VALUES);
    for (let seed = 0; seed < ITERATIONS; seed++) {
      const r = rng(seed);
      const value = randomQuery(r);
      const cursor = int(r, value.length + 1);
      const out = suggestAtCursor(value, cursor, OPTIONS).suggestions.map(
        o => o.value,
      );
      if (new Set(out).size !== out.length || out.some(o => !known.has(o))) {
        failures.push(`seed ${seed}: ${JSON.stringify(value)} @${cursor}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('typing any prefix of a pair keeps it suggested, in any context', () => {
    const failures: string[] = [];
    for (let seed = 0; seed < ITERATIONS; seed++) {
      const r = rng(seed);
      const pair = pick(r, PAIRS);
      const colon = pair.indexOf(':"');
      const field = pair.slice(0, colon);
      // At least one character, and never stop mid-escape.
      let k = 1 + int(r, pair.length);
      if (pair[k - 1] === '\\') k++;
      const typed = pair.slice(0, k);
      const lead = pick(r, ['', '', '-', '(', '+', 'NOT ']);
      const trail = pick(r, ['', '', ')']);
      const ctxBefore = randomContext(r);
      const ctxAfter = randomContext(r);
      const before = (ctxBefore ? ctxBefore + ' ' : '') + lead;
      const after = trail + (ctxAfter ? ' ' + ctxAfter : '');
      const value = before + typed + after;
      const cursor = before.length + typed.length;

      const { term, suggestions } = suggestAtCursor(value, cursor, OPTIONS);
      const out = suggestions.map(o => o.value);
      const expected = typed.length > colon ? pair : field;
      const where = `seed ${seed}: ${JSON.stringify(value.slice(0, cursor) + '|' + value.slice(cursor))}`;
      if (!out.includes(expected)) {
        failures.push(`${where}: missing ${expected}`);
        continue;
      }
      const res = applySuggestion(value, term, expected);
      if (res.value !== before + expected + after) {
        failures.push(`${where}: accepted as ${JSON.stringify(res.value)}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('typing a simple value without quotes finds the quoted pair', () => {
    const failures: string[] = [];
    const simple = VALUES.filter(v => /^[\w-]+$/.test(v));
    for (let seed = 0; seed < ITERATIONS; seed++) {
      const r = rng(seed);
      const field = pick(r, FIELDS);
      const val = pick(r, simple);
      const typed = `${escapeLuceneField(field)}:${val.slice(0, 1 + int(r, val.length))}`;
      const out = suggestAtCursor(typed, typed.length, OPTIONS).suggestions;
      const pair = `${escapeLuceneField(field)}:"${val}"`;
      if (!out.some(o => o.value === pair)) {
        failures.push(`seed ${seed}: ${typed}| missing ${pair}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('an exactly typed option ranks first', () => {
    const failures: string[] = [];
    for (const option of OPTION_VALUES) {
      const out = suggestAtCursor(option, option.length, OPTIONS).suggestions;
      if (out[0]?.value !== option) {
        failures.push(`${option}| ranked ${out[0]?.value}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('an exactly typed option ranks first in every context and form', () => {
    const failures: string[] = [];
    const contexts: [string, string][] = [
      ['', ''],
      ['-', ''],
      ['(', ')'],
      ['NOT ', ''],
      ['SeverityText:"error" ', ' Body:"a b"'],
      ['(level:"x" OR ', ')'],
      ['Body:"x"\n', ''],
    ];
    for (const option of OPTION_VALUES) {
      const colon = option.indexOf(':"');
      const forms = [option];
      if (colon >= 0) {
        const field = option.slice(0, colon);
        const value = option.slice(colon + 2, -1);
        // The same pair typed without quotes, and with the field in another case.
        if (/^[\w-]+$/.test(value)) forms.push(`${field}:${value}`);
        forms.push(`${field.toLowerCase()}:${option.slice(colon + 1)}`);
      }
      for (const form of forms) {
        for (const [before, after] of contexts) {
          const value = before + form + after;
          const cursor = before.length + form.length;
          const out = suggestAtCursor(value, cursor, OPTIONS).suggestions;
          if (out[0]?.value !== option) {
            failures.push(
              `${JSON.stringify(value.slice(0, cursor) + '|' + value.slice(cursor))} ranked ${out[0]?.value}`,
            );
          }
        }
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('suggests nothing between two terms', () => {
    const failures: string[] = [];
    for (let seed = 0; seed < ITERATIONS; seed++) {
      const r = rng(seed);
      const a = randomContext(r) || 'foo';
      const b = randomContext(r) || 'bar';
      const value = `${a}  ${b}`;
      const out = suggestAtCursor(value, a.length + 1, OPTIONS).suggestions;
      if (out.length > 0)
        failures.push(`seed ${seed}: ${JSON.stringify(value)}`);
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });
});
