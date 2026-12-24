import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  type Completion,
  CompletionContext,
  completionStatus,
  currentCompletions,
  deleteBracketPair,
  insertBracket,
  setSelectedCompletion,
  startCompletion,
} from '@codemirror/autocomplete';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { ColumnMeta, JSDataType } from '@hyperdx/common-utils/dist/clickhouse';
import { fromPartial } from '@total-typescript/shoehorn';

import {
  AGGREGATE_FUNCTIONS,
  ALL_KEYWORDS,
  KEYWORDS_FOR_WHERE_OR_ORDER_BY,
  REGULAR_FUNCTIONS,
} from '@/components/SQLEditor/constants';
import type { ColumnValues } from '@/components/SQLEditor/sqlCompletionSource';
import {
  createIdentifierCompletionSource,
  fieldsToSqlIdentifiers,
} from '@/components/SQLEditor/utils';
import { clickhouseSql } from '@/utils/codeMirror';

/** What the list shows: Map keys are matched under `Col.key` but display `Col['key']`. */
export const shownLabel = (c: Completion) => c.displayLabel ?? c.label;

/** The columns of an OTel logs/traces table, by type. */
export const TABLE_COLUMNS = new Map([
  [
    0,
    [
      {
        name: 'ResourceAttributes',
        type: 'Map(LowCardinality(String), String)',
      },
      { name: 'SpanAttributes', type: 'Map(LowCardinality(String), String)' },
      { name: 'LogAttributes', type: 'Map(LowCardinality(String), String)' },
      { name: 'Payload', type: 'JSON' },
      { name: 'JsonAttrs', type: 'JSON' },
    ].map(c => fromPartial<ColumnMeta>(c)),
  ],
]);

/** SQL identifiers for field paths, as the editors build them. */
export const sqlIdentifiers = (paths: string[][]) =>
  fieldsToSqlIdentifiers(
    paths.map(path =>
      fromPartial({ path, type: 'String', jsType: JSDataType.String }),
    ),
    TABLE_COLUMNS,
  );

// An OTel logs/traces schema as `useMultipleAllFields` reports it, plus Map
// keys and JSON paths with characters outside identifiers.
export const FIELD_PATHS: string[][] = [
  ['Timestamp'],
  ['TimestampTime'],
  ['TraceId'],
  ['SpanId'],
  ['TraceFlags'],
  ['SeverityText'],
  ['SeverityNumber'],
  ['ServiceName'],
  ['Body'],
  ['ResourceSchemaUrl'],
  ['ScopeName'],
  ['ScopeVersion'],
  ['SpanName'],
  ['SpanKind'],
  ['Duration'],
  ['StatusCode'],
  ['ResourceAttributes'],
  ['SpanAttributes'],
  ['LogAttributes'],
  ['ResourceAttributes', 'service.name'],
  ['ResourceAttributes', 'service.namespace'],
  ['ResourceAttributes', 'host.name'],
  ['ResourceAttributes', 'k8s.pod.name'],
  ['ResourceAttributes', 'k8s.namespace.name'],
  ['ResourceAttributes', 'app.kubernetes.io/name'],
  ['ResourceAttributes', 'cloud.region'],
  ['SpanAttributes', 'http.route'],
  ['SpanAttributes', 'http.status_code'],
  ['SpanAttributes', 'http.method'],
  ['SpanAttributes', 'net.peer.ip'],
  ['LogAttributes', 'x-forwarded-for'],
  ['LogAttributes', 'x-request-id'],
  ['LogAttributes', 'http.status_code'],
  ['LogAttributes', 'http.status'],
  ['LogAttributes', 'user agent'],
  ['LogAttributes', 'error'],
  ['LogAttributes', "it's"],
  ['LogAttributes', 'C:\\dir'],
  ['LogAttributes', 'a]b'],
  ['LogAttributes', 'a[0]'],
  ['LogAttributes', '🔥 hot'],
  ['Payload'],
  ['Payload', 'user.id'],
  ['Payload', 'http.status-code'],
  ['JsonAttrs', 'http.method'],
];

export const COLUMNS = sqlIdentifiers(FIELD_PATHS);

// The forms `useSqlVariableCompletions` offers for a `service` and a `svc`
// variable.
export const VARIABLES: Completion[] = [
  { label: '$__filter($service)', type: 'function' },
  { label: '$service', type: 'variable' },
  { label: '${service}', type: 'variable' },
  { label: '${service:sqlstring}', type: 'variable' },
  { label: '${service:csv}', type: 'variable' },
  { label: '${service:regex}', type: 'variable' },
  { label: '$__timeFilter', apply: '$__timeFilter(', type: 'function' },
  { label: '$__filters', type: 'function' },
  { label: '$svc', type: 'variable' },
  { label: '${svc}', type: 'variable' },
  { label: '${svc:regex}', type: 'variable' },
  { label: '${svc:csv}', type: 'variable' },
  { label: '$__filter($svc)', type: 'variable' },
];

export const variable = (label: string): Completion => ({
  label,
  type: 'variable',
});
export const keyword = (label: string): Completion => ({
  label,
  type: 'keyword',
});
export const fn = (label: string): Completion => ({
  label,
  type: 'function',
  apply: `${label}(`,
});

/** What SQLInlineEditor builds for a WHERE / ORDER BY / SELECT input. */
export const WHERE: Completion[] = [
  ...COLUMNS.map(variable),
  ...KEYWORDS_FOR_WHERE_OR_ORDER_BY.map(keyword),
  ...REGULAR_FUNCTIONS.map(fn),
  ...VARIABLES,
];

/** What SQLEditor builds for a raw SQL chart. */
export const RAW: Completion[] = [
  ...['otel_logs', 'default', 'default.otel_logs'].map(variable),
  ...COLUMNS.map(variable),
  ...ALL_KEYWORDS.map(keyword),
  ...REGULAR_FUNCTIONS.map(fn),
  ...AGGREGATE_FUNCTIONS.map(fn),
  ...VARIABLES,
];

// jsdom has no layout. CodeMirror measures text in an animation frame, which
// fires once a test runs long enough, and throws without these.
beforeAll(() => {
  Range.prototype.getClientRects = () => fromPartial<DOMRectList>([]);
  Range.prototype.getBoundingClientRect = () =>
    fromPartial<DOMRect>({ top: 0, left: 0, right: 0, bottom: 0 });
});

const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach(v => v.destroy()));

function openEditor(input: string, extensions: Extension) {
  const cursor = input.indexOf('|');
  const view = new EditorView({
    state: EditorState.create({
      doc: input.replace('|', ''),
      selection: { anchor: cursor },
      extensions: [clickhouseSql(), extensions],
    }),
    parent: document.body,
  });
  views.push(view);
  return view;
}

async function settle(view: EditorView) {
  for (let i = 0; i < 100 && completionStatus(view.state) === 'pending'; i++) {
    await new Promise(r => setTimeout(r, 10));
  }
}

export function withCursor(view: EditorView) {
  const doc = view.state.doc.toString();
  const head = view.state.selection.main.head;
  return doc.slice(0, head) + '|' + doc.slice(head);
}

const labelsOf = (view: EditorView) =>
  currentCompletions(view.state).map(shownLabel);

/**
 * Accepts `label` (default: the first) from the open list and returns the
 * document with `|` at the cursor, or null when it is not offered.
 */
function acceptIn(view: EditorView, label?: string) {
  const labels = labelsOf(view);
  const index = label == null ? 0 : labels.indexOf(label);
  if (labels.length === 0 || index < 0) return null;
  view.dispatch({ effects: setSelectedCompletion(index) });
  acceptCompletion(view);
  return withCursor(view);
}

/**
 * The completion source's raw result at `|`, before CodeMirror filters it:
 * null when it offers nothing. `explicit` is Ctrl+Space.
 */
export function completionResult(
  input: string,
  { completions = WHERE, explicit = false } = {},
) {
  const pos = input.indexOf('|');
  const state = EditorState.create({
    doc: input.replace('|', ''),
    extensions: clickhouseSql(),
  });
  return createIdentifierCompletionSource(completions)(
    new CompletionContext(state, pos, explicit),
  );
}

/**
 * Opens an editor with `|` as the cursor and presses Ctrl+Space, so
 * CodeMirror's own fuzzy filtering and ranking apply.
 */
export async function complete(
  input: string,
  completions = WHERE,
  values?: ColumnValues,
) {
  const view = openEditor(
    input,
    autocompletion({
      override: [
        createIdentifierCompletionSource(completions, () => values ?? null),
      ],
      activateOnTyping: false,
      interactionDelay: 0,
    }),
  );
  startCompletion(view);
  await settle(view);
  return {
    labels: labelsOf(view),
    accept: (label?: string) => acceptIn(view, label),
  };
}

/**
 * Types `keys` one at a time at `|`, letting the list open as it does while
 * typing; `\b` is Backspace. With `autoclose` (the default) brackets and
 * quotes close as in the editor. `raw` uses the raw SQL completions.
 * Returns the text and labels after each key.
 */
export async function type(
  input: string,
  keys: string,
  {
    completions,
    autoclose = true,
    raw = false,
    values,
  }: {
    completions?: Completion[];
    autoclose?: boolean;
    raw?: boolean;
    values?: ColumnValues;
  } = {},
) {
  const view = openEditor(input, [
    autoclose ? closeBrackets() : [],
    autocompletion({
      override: [
        createIdentifierCompletionSource(
          completions ?? (raw ? RAW : WHERE),
          () => values ?? null,
        ),
      ],
      activateOnTypingDelay: 0,
      interactionDelay: 0,
    }),
  ]);

  const steps: { text: string; labels: string[] }[] = [];
  for (const ch of keys) {
    if (ch === '\b') {
      if (!(autoclose && deleteBracketPair(view))) {
        const { head } = view.state.selection.main;
        view.dispatch({
          changes: { from: head - 1, to: head },
          userEvent: 'delete.backward',
        });
      }
    } else {
      view.dispatch(
        (autoclose ? insertBracket(view.state, ch) : null) ??
          view.state.update(view.state.replaceSelection(ch), {
            userEvent: 'input.type',
          }),
      );
    }
    await new Promise(r => setTimeout(r, 20));
    await settle(view);
    steps.push({ text: withCursor(view), labels: labelsOf(view) });
  }
  return {
    steps,
    labels: labelsOf(view),
    /** Enter: accepts `label` or the selected option; with no list open the text is unchanged. */
    accept: (label?: string) => {
      if (label != null) return acceptIn(view, label);
      acceptCompletion(view);
      return withCursor(view);
    },
  };
}

// Jest runs every file under `__tests__` as a suite, so this one needs a test
// of its own; it registers only when this file is the suite being run.
if (expect.getState().testPath === __filename) {
  it('builds fixtures of distinct labels', () => {
    for (const list of [WHERE, RAW]) {
      const labels = list.map(c => c.label);
      expect(new Set(labels).size).toBe(labels.length);
    }
  });
}
