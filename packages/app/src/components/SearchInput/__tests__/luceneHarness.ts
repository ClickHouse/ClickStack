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

/** A field option as `LuceneLanguageFormatter` builds it. */
export const field = (path: string) => escapeLuceneField(path);
/** A `field:"value"` option as `LuceneLanguageFormatter` builds it. */
export const pair = (path: string, value: string) =>
  `${escapeLuceneField(path)}:"${escapeLucenePhrase(value)}"`;

export const LONG_VALUE = `${'x'.repeat(3000)}needle${'y'.repeat(3000)}`;

// An OTel logs/traces schema plus awkward names: escaped colons and spaces,
// dashes, slashes, and a lowercase `level`/`duration` beside the columns.
export const FIELDS = [
  'Timestamp',
  'Body',
  'ServiceName',
  'SeverityText',
  'TraceId',
  'SpanId',
  'SpanName',
  'StatusCode',
  'Duration',
  'duration',
  'level',
  'url',
  'k',
  'ResourceAttributes.service.name',
  'ResourceAttributes.level',
  'ResourceAttributes.k8s:pod',
  'ResourceAttributes.k8s.pod.name',
  'ResourceAttributes.k8s.namespace.name',
  'ResourceAttributes.k8s.pod.labels.app.kubernetes.io/name',
  'ResourceAttributes.cloud.region',
  'ResourceAttributes.host.name',
  'SpanAttributes.http.route',
  'SpanAttributes.http.status_code',
  'SpanAttributes.http.url',
  'SpanAttributes.net.peer.ip',
  'SpanAttributes.user agent',
  'LogAttributes.http.status_code',
  'LogAttributes.http.method',
  'LogAttributes.x-forwarded-for',
  'LogAttributes.x-request-id',
  'LogAttributes.weird:key',
  'LogAttributes.user agent',
  'LogAttributes.error',
  'LogAttributes.retry_delta',
  'LogAttributes.started_at',
  'LogAttributes.message',
  'LogAttributes.exception.message',
  'LogAttributes.path',
];

/** Values per field, most frequent first. */
export const VALUES: [string, string[]][] = [
  [
    'ServiceName',
    [
      'frontend',
      'frontend-proxy',
      'checkout',
      'cart',
      'front-proxy',
      'front',
      'checkout-service',
      'api gateway',
      'microservices',
      'service-mesh',
      'café',
      'payment service',
    ],
  ],
  ['SeverityText', ['error', 'info', 'ERROR', 'warn', 'debug']],
  ['TraceId', ['4bf92f3577b34da6a3ce929d0e0e4736']],
  ['SpanName', ['GET /api/users/{id}', 'render(App)', 'POST /checkout']],
  ['StatusCode', ['ERROR', 'OK']],
  ['Duration', ['-1']],
  ['url', ['https://api.example.com']],
  ['k', ['a\\b', 'a\\']],
  [
    'ResourceAttributes.service.name',
    ['frontend', 'checkout', 'payment-service', 'checkout-service'],
  ],
  ['ResourceAttributes.k8s:pod', ['web-1']],
  ['ResourceAttributes.k8s.pod.name', ['frontend-7d9f8b6c5-x2x4z']],
  ['ResourceAttributes.k8s.pod.labels.app.kubernetes.io/name', ['nginx']],
  ['ResourceAttributes.cloud.region', ['us-east-1', 'eu-west-1']],
  [
    'SpanAttributes.http.route',
    ['/api/users/{id}', '/api/v1/search?q=', '/static/*'],
  ],
  ['SpanAttributes.http.status_code', ['200', '205', '500', '503', '404']],
  ['SpanAttributes.http.url', ['https://api.example.com/v1/users?id=1&x=2']],
  ['SpanAttributes.net.peer.ip', ['10.0.0.12', '192.168.1.1', '::1']],
  ['SpanAttributes.user agent', ['Mozilla/5.0 (X11; Linux x86_64)']],
  ['LogAttributes.x-request-id', ['abc-123']],
  ['LogAttributes.error', ['false', 'true']],
  ['LogAttributes.retry_delta', ['3', '-5']],
  ['LogAttributes.started_at', ['2026-12-17T10:15:00Z']],
  ['LogAttributes.message', ['deploy 🚀 done', 'say "hi" to ops']],
  [
    'LogAttributes.exception.message',
    ['dial tcp redis:6379 connection refused', 'error code: 500 upstream'],
  ],
  ['LogAttributes.path', ['C:\\Users\\app']],
  [
    'Body',
    [
      'connection "reset" by peer',
      'GET /api/cart',
      'GET http://x.io/a?b=c',
      'say "hi"',
      '(paren)',
      '🔥 fire',
      '',
      LONG_VALUE,
      'connection refused',
      '{"level":"error","msg":"timeout"}',
      'error code:',
      'error "connection refused"',
      'timeout AND retry',
    ],
  ],
];

export const OPTION_VALUES = [
  ...FIELDS.map(field),
  ...VALUES.flatMap(([f, vs]) => vs.map(v => pair(f, v))),
];

export const optionsFrom = (values: readonly string[]) =>
  parseSuggestions(values.map(value => ({ value, label: value })));

export const OPTIONS = optionsFrom(OPTION_VALUES);

type ParsedOptions = ReturnType<typeof optionsFrom>;

/** Splits the `|` cursor marker out of `input`. */
export function parseCursor(input: string) {
  const cursor = input.indexOf('|');
  return { text: input.replace('|', ''), cursor };
}

export const withCursor = (text: string, cursor: number) =>
  `${text.slice(0, cursor)}|${text.slice(cursor)}`;

/** The term at `|` drawn into the text as `[...]`. */
export function termRange(input: string) {
  const { text, cursor } = parseCursor(input);
  const { from, to } = getTermAtCursor(text, cursor);
  return `${text.slice(0, from)}[${text.slice(from, to)}]${text.slice(to)}`;
}

/**
 * Suggestions at `|`, as the search bar computes them. `range` is the text
 * a suggestion replaces, drawn as `[...]`; `accept` applies `pick` (default:
 * the top suggestion) and returns the result with `|` at the cursor, or null
 * when there is nothing to accept.
 */
export function run(
  input: string,
  options: ParsedOptions = OPTIONS,
  opts: { limit?: number; showAllOnEmpty?: boolean } = {},
) {
  const { text, cursor } = parseCursor(input);
  const { term, suggestions: found } = suggestAtCursor(
    text,
    cursor,
    options,
    opts,
  );
  const suggestions = found.map(o => o.value);
  return {
    suggestions,
    range: `${text.slice(0, term.from)}[${text.slice(term.from, term.to)}]${text.slice(term.to)}`,
    accept(pick: string | undefined = suggestions[0]): string | null {
      if (pick == null) return null;
      const r = applySuggestion(text, term, pick);
      return withCursor(r.value, r.cursor);
    },
  };
}

export type ReplayScenario = {
  name: string;
  before?: string;
  type: string;
  after?: string;
  /** Expected once the term has a `:` */
  target: string;
  /** Expected while only the field name is typed; defaults to `target` */
  fieldTarget?: string;
  result: string;
};

/**
 * Types `type` one character at a time between `before` and `after`. Returns
 * every step whose top 10 lacks the expected option, and the text after
 * accepting it at the end (`|` marks the cursor).
 */
export function replay(
  {
    before = '',
    type,
    after = '',
    target,
    fieldTarget = target,
  }: ReplayScenario,
  options: ParsedOptions = OPTIONS,
) {
  const misses: string[] = [];
  const termStart = before.split(/\s/).pop() ?? '';
  let accepted = '';
  for (let i = 1; i <= type.length; i++) {
    const typed = type.slice(0, i);
    const value = before + typed + after;
    const cursor = before.length + typed.length;
    if (/^[-+!(]*$/.test(termStart + typed)) continue;
    const expected = (termStart + typed).includes(':') ? target : fieldTarget;
    const { term, suggestions } = suggestAtCursor(value, cursor, options, {
      limit: 10,
    });
    if (!suggestions.some(s => s.value === expected)) {
      misses.push(withCursor(value, cursor));
    }
    if (i === type.length) {
      const r = applySuggestion(value, term, expected);
      accepted = withCursor(r.value, r.cursor);
    }
  }
  return { misses, accepted };
}

// Jest runs every file under `__tests__` as a suite, so this one needs a test
// of its own; it registers only when this file is the suite being run.
if (expect.getState().testPath === __filename) {
  it('builds a fixture of distinct fields and pairs', () => {
    expect(new Set(OPTION_VALUES).size).toBe(OPTION_VALUES.length);
    const pairs = OPTIONS.filter(o => o.field != null);
    expect(pairs).toHaveLength(OPTION_VALUES.length - FIELDS.length);
  });
}
