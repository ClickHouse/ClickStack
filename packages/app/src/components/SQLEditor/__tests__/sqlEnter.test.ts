import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  completionStatus,
  insertBracket,
} from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

import { WHERE } from '@/components/SQLEditor/__tests__/sqlCompletionHarness';
import { valueAtCursor } from '@/components/SQLEditor/sqlCursor';
import { createIdentifierCompletionSource } from '@/components/SQLEditor/utils';
import { clickhouseSql } from '@/utils/codeMirror';

// Enter in the WHERE input runs the query unless a suggestion was picked with
// the arrow keys. A query typed in full, or edited one character at a time,
// must reach the search exactly as written, whatever the list offers.

const VALUES: Record<string, string[]> = {
  ServiceName: [
    'frontend',
    'frontend-proxy',
    'checkout',
    'payment-service',
    'api',
    'cart',
  ],
  SeverityText: ['info', 'INFO', 'error', 'warn', 'warning', 'debug'],
  'ResourceAttributes.service.name': ['frontend', 'checkout', 'api'],
  'LogAttributes.http.status_code': ['200', '404', '500'],
  Body: ['error', 'Error connecting', 'timeout'],
};

let view: EditorView;
const getValues = () => {
  const v = valueAtCursor(view.state, view.state.selection.main.head);
  return v && VALUES[v.name] ? { name: v.name, values: VALUES[v.name] } : null;
};

/** The WHERE input's completion setup, as `SQLInlineEditor` configures it. */
function open(doc = '') {
  view?.destroy();
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      extensions: [
        clickhouseSql(),
        closeBrackets(),
        autocompletion({
          override: [createIdentifierCompletionSource(WHERE, getValues)],
          selectOnOpen: false,
          activateOnTypingDelay: 0,
          interactionDelay: 0,
        }),
      ],
    }),
  });
}

async function settle() {
  await new Promise(r => setTimeout(r, 0));
  for (let i = 0; i < 50 && completionStatus(view.state) === 'pending'; i++) {
    await new Promise(r => setTimeout(r, 10));
  }
}

function typeChar(ch: string) {
  view.dispatch(
    insertBracket(view.state, ch) ??
      view.state.update(view.state.replaceSelection(ch), {
        userEvent: 'input.type',
      }),
  );
}

/** The text Enter leaves: an accepted completion, or the query as is. */
function afterEnter() {
  acceptCompletion(view);
  return view.state.doc.toString();
}

const QUERIES = [
  "ServiceName = 'checkout'",
  "ServiceName = 'frontend'",
  "ServiceName != 'api'",
  "ServiceName <> 'cart'",
  "SeverityText = 'error'",
  "SeverityText = 'err'",
  "SeverityText = 'INFO'",
  "SeverityText = 'info' AND ServiceName = 'api'",
  "SeverityText IN ('error', 'warn')",
  "ServiceName NOT IN ('api', 'cart')",
  "ServiceName IN ('frontend')",
  "Body ILIKE '%error%'",
  "Body LIKE 'Error%'",
  "Body NOT ILIKE '%timeout%'",
  "ServiceName ILIKE '%front%'",
  "Body = ''",
  "ServiceName != ''",
  'Body IS NULL',
  'Body IS NOT NULL',
  'ServiceName is null',
  'Duration > 1000',
  'Duration >= 100 AND Duration < 500',
  'Duration BETWEEN 10 AND 20',
  'StatusCode = 500',
  "ResourceAttributes['service.name'] = 'frontend'",
  "ResourceAttributes['service.name'] != 'api'",
  "LogAttributes['http.status_code'] = '500'",
  "LogAttributes['http.status_code'] IN ('404', '500')",
  "mapContains(LogAttributes, 'user.id')",
  "has(Tags, 'prod')",
  "lower(ServiceName) = 'frontend'",
  "match(Body, 'err.*')",
  "positionCaseInsensitive(Body, 'timeout') > 0",
  "toString(StatusCode) = '200'",
  'Timestamp > now() - INTERVAL 1 HOUR',
  "toStartOfHour(Timestamp) = '2024-01-01 00:00:00'",
  "ServiceName = 'checkout' OR ServiceName = 'cart'",
  "(ServiceName = 'api' OR ServiceName = 'cart') AND SeverityText = 'error'",
  "NOT (ServiceName = 'api')",
  "NOT Body ILIKE '%ok%'",
  "ServiceName = 'checkout' and SeverityText = 'error'",
  "ServiceName = 'checkout' or SeverityText = 'warn'",
  "ServiceName='checkout'",
  "ServiceName= 'checkout'",
  'ServiceName = $svc',
  "ServiceName = '${svc}'",
  'ServiceName IN (${services})',
  'Duration > $threshold',
  "Body ILIKE '%it''s%'",
  "Body = 'C:\\\\temp'",
  "ServiceName = 'payment-service'",
  "ServiceName = 'frontend-proxy'",
  'Duration::Int64 > 5',
  'toFloat64(Duration) / 1000 > 1.5',
  'Duration % 2 = 0',
  'length(Body) > 100',
  "SeverityText = 'error'\nAND ServiceName = 'api'",
  "ServiceName IN (\n  'api',\n  'cart'\n)",
  "Body ILIKE '%error%' AND ServiceName IN ('api', 'checkout')",
  "ServiceName LIKE 'front%'",
  "SeverityText = 'warn' -- noisy",
  "SeverityText = 'warn' /* noisy */",
  '1 = 1',
  'true',
  "ServiceName = 'api' AND Body != 'ok' AND Duration > 0",
  "SeverityText ilike 'err%'",
  "SpanAttributes['http.method'] = 'GET'",
  "TraceId = 'abc123'",
  "TraceId != ''",
  'empty(TraceId)',
  'notEmpty(TraceId)',
  "ServiceName = 'cart' AND NOT SeverityText = 'debug'",
  "Body ILIKE '%%'",
  "ServiceName in ('api','cart')",
  "ServiceName = 'api' AND",
  'ServiceName =',
  'SeverityText IN ()',
  "countEqual(Tags, 'x') > 0",
  "arrayExists(x -> x = 'a', Tags)",
  "ServiceName = 'check'",
  "ServiceName = 'fr'",
  "Body ILIKE 'error'",
  "ServiceName != 'frontend' AND ServiceName != 'checkout'",
  "Timestamp > '2024-01-01'",
];

describe('Enter in the SQL WHERE input', () => {
  it.each(QUERIES)('runs %j as typed', async q => {
    open();
    for (const ch of q) {
      typeChar(ch);
      await settle();
    }
    expect(view.state.doc.toString()).toBe(q);
    expect(afterEnter()).toBe(q);
  });

  it.each(QUERIES)('runs %j as typed after retyping any character', async q => {
    const changed: string[] = [];
    for (let i = 1; i <= q.length; i++) {
      if (!/[\w'%.-]/.test(q[i - 1])) continue;
      open(q);
      view.dispatch({
        changes: { from: i - 1, to: i },
        selection: { anchor: i - 1 },
      });
      // Inserted as is: closing brackets would pair a retyped quote, a typing
      // change rather than the list's.
      view.dispatch(
        view.state.update(view.state.replaceSelection(q[i - 1]), {
          userEvent: 'input.type',
        }),
      );
      await settle();
      const result = afterEnter();
      if (result !== q)
        changed.push(`${q.slice(0, i)}|${q.slice(i)} -> ${result}`);
    }
    expect(changed).toEqual([]);
  });
});
