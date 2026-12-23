import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';

import { createIdentifierCompletionSource } from '@/components/SQLEditor/utils';
import { clickhouseSql } from '@/utils/codeMirror';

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

const COLUMNS = ['ServiceName', 'SeverityText', 'Body', 'Timestamp'];
const MAP_KEYS = {
  LogAttributes: ['x-forwarded-for', 'http.status_code', 'user agent', "it''s"],
  ResourceAttributes: ['service.name', 'k8s.pod.name'],
};
const MAP_LABELS = Object.entries(MAP_KEYS).flatMap(([col, keys]) =>
  keys.map(k => `${col}['${k}']`),
);
const VARIABLES = ['$svc', '${svc}', '${svc:regex}', '$__filter($svc)'];
const COMPLETIONS = [
  ...COLUMNS,
  ...MAP_LABELS,
  ...VARIABLES,
  'AND',
  'OR',
  'lower',
].map(label => ({ label }));
const source = createIdentifierCompletionSource(COMPLETIONS);

/** SQL that leaves the lexer back in code: every string and comment closed. */
function balancedPrefix(r: Rand) {
  const pieces = [
    "Body = 'it''s' AND ",
    "Body = 'a\\'b' AND ",
    "Body = '-- not a comment' AND ",
    "Body = '/* not */' AND ",
    'lower("Quoted Col") = 1 AND ',
    '`back tick` = 1 AND ',
    '-- comment\n',
    '/* block\ncomment */ ',
    "LogAttributes['x-forwarded-for'] = 'a' AND ",
    'count(*) > 0 AND ',
    '{p:String} = 1 AND ',
    "ServiceName IN ('a', 'b') AND ",
    'Timestamp::Date = today() AND ',
    '\n',
    "Body LIKE '%$svc%' AND ",
  ];
  return Array.from({ length: int(r, 4) }, () => pick(r, pieces)).join('');
}

function randomSuffix(r: Rand) {
  return pick(r, ['', '', ' AND x = 1', ')', "'", "']", ' -- c', "'] = 'v'"]);
}

const prefixOf = (r: Rand, s: string) => s.slice(0, 1 + int(r, s.length));

function complete(doc: string, pos: number, explicit = false) {
  const state = EditorState.create({ doc, extensions: clickhouseSql() });
  return source(new CompletionContext(state, pos, explicit));
}

type Case = {
  doc: string;
  pos: number;
  check: (res: ReturnType<typeof complete>) => string | null;
};

/** Builds a document whose lexical state at the cursor is known. */
function randomCase(r: Rand): Case {
  const before = balancedPrefix(r);
  const after = randomSuffix(r);
  const kind = int(r, 8);
  const at = (typed: string, check: Case['check'], trailing = after) => ({
    doc: before + typed + trailing,
    pos: before.length + typed.length,
    check,
  });

  switch (kind) {
    case 0: {
      const col = pick(r, COLUMNS);
      const typed = prefixOf(r, col);
      return at(typed, res =>
        res == null
          ? 'no completions for a column prefix'
          : res.from !== before.length
            ? `from ${res.from}, expected ${before.length}`
            : !res.options.some(o => o.label === col)
              ? `missing ${col}`
              : null,
      );
    }
    case 1: {
      const label = pick(r, MAP_LABELS);
      const keyStart = label.indexOf("['") + 2;
      let typedLen = keyStart + int(r, label.length - keyStart - 2);
      // Never stop between the two quotes of an escaped `''`.
      if (label[typedLen - 1] === "'" && typedLen > keyStart) typedLen++;
      const typed = label.slice(0, typedLen);
      const closed = r() < 0.5;
      const trailing = (closed ? "']" : '') + after;
      return at(
        typed,
        res =>
          res == null
            ? 'no completions inside a Map subscript'
            : res.from !== before.length
              ? `from ${res.from}, expected the column start ${before.length}`
              : closed && res.to !== before.length + typed.length + 2
                ? `to ${res.to} does not cover the closing ']`
                : null,
        trailing,
      );
    }
    case 2: {
      const text = pick(r, ['fro', '%err', 'Ser', 'a b c', '', 'it\\']);
      return at(`${pick(r, ["= '", "LIKE '", "IN ('a', '"])}${text}`, res =>
        res == null ? null : 'completions inside a string',
      );
    }
    case 3: {
      const frag = prefixOf(r, pick(r, VARIABLES));
      if (frag.includes('(')) return randomCase(r);
      const opener = pick(r, ["match(Body, '", "LIKE '%"]);
      return at(`${opener}${frag}`, res =>
        res == null
          ? `no variables for ${frag}`
          : res.options.some(o => !o.label.startsWith('$'))
            ? 'non-variable completions inside a string'
            : res.from !== before.length + opener.length
              ? `from ${res.from} does not start at the $`
              : null,
      );
    }
    case 4:
      return at(`-- ${prefixOf(r, 'ServiceName')}`, res =>
        res == null ? null : 'completions inside a line comment',
      );
    case 5:
      return at(`/* ${prefixOf(r, 'ServiceName')}`, res =>
        res == null ? null : 'completions inside a block comment',
      );
    case 6: {
      // Inside a quoted identifier only plain columns, replacing the text
      // between the quotes.
      const quote = pick(r, ['`', '"']);
      const typed = prefixOf(r, 'ServiceName');
      return at(quote + typed, res =>
        res == null
          ? 'no columns inside a quoted identifier'
          : res.from !== before.length + 1
            ? `from ${res.from} is not just inside the quote`
            : res.options.some(o => !COLUMNS.includes(o.label))
              ? 'non-column completions inside a quoted identifier'
              : null,
      );
    }
    default: {
      const [col, keys] = pick(r, Object.entries(MAP_KEYS));
      const key = pick(
        r,
        keys.filter(k => /^[\w.]+$/.test(k)),
      );
      const typed = `${col}.${key.slice(0, int(r, key.length + 1))}`;
      const label = `${col}['${key}']`;
      return at(typed, res =>
        res == null
          ? 'no completions for dotted Map access'
          : !res.options.some(o => (o.displayLabel ?? o.label) === label)
            ? `missing ${label}`
            : null,
      );
    }
  }
}

const ITERATIONS = 3000;

describe('SQL autocomplete properties', () => {
  it('completes only what the cursor sits in, after any balanced SQL', () => {
    const failures: string[] = [];
    for (let seed = 0; seed < ITERATIONS; seed++) {
      const r = rng(seed);
      const { doc, pos, check } = randomCase(r);
      const res = complete(doc, pos);
      const problem = check(res);
      if (problem != null) {
        failures.push(
          `seed ${seed}: ${JSON.stringify(doc.slice(0, pos) + '|' + doc.slice(pos))}: ${problem}`,
        );
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('the replaced range always contains the cursor and stays in the document', () => {
    const failures: string[] = [];
    const pieces = ["'", '"', '`', '[', ']', '--', '/*', '*/', '\n', ' ', '$'];
    for (let seed = 0; seed < ITERATIONS; seed++) {
      const r = rng(seed);
      let doc = '';
      for (let i = int(r, 12); i > 0; i--) {
        doc += r() < 0.5 ? pick(r, pieces) : pick(r, COMPLETIONS).label;
      }
      const pos = int(r, doc.length + 1);
      const res = complete(doc, pos, r() < 0.5);
      if (
        res != null &&
        !(
          res.from >= 0 &&
          res.from <= pos &&
          pos <= (res.to ?? pos) &&
          (res.to ?? pos) <= doc.length
        )
      ) {
        failures.push(
          `seed ${seed}: ${JSON.stringify(doc)} @${pos}: ${res.from}-${res.to}`,
        );
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });
});
