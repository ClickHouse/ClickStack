// No heading, so query_guide and the EE notebook system prompt can each add
// their own. Keep it static: a cached prompt prefix must stay byte-identical.

export const OTEL_SEMCONV_GUIDE = `Attribute keys depend on the SDK that sent the data. ClickStack SDKs (clickstack-node,
clickstack-browser) and current OpenTelemetry instrumentations send the current keys;
older @hyperdx SDKs and instrumentations send the legacy keys. One source can hold both,
so check mapAttributeKeys from clickstack_describe_source before filtering.

  Concept         Current key                                       Legacy key
  HTTP method     SpanAttributes['http.request.method']             http.method
  HTTP status     SpanAttributes['http.response.status_code']       http.status_code
  URL             url.full (client); url.path (server)              http.url; http.target
  Remote host     server.address                                    net.peer.name, http.host
  Database        db.system.name, db.query.text, db.namespace       db.system, db.statement, db.name
  Environment     ResourceAttributes['deployment.environment.name'] deployment.environment
  Session         SpanAttributes / LogAttributes['session.id']      ResourceAttributes['rum.sessionId']
  End user        user.id, user.email, user.name                    userId, userEmail, userName
  User agent      user_agent.original (browser: ResourceAttributes) http.user_agent
  HTTP latency    metric http.server.request.duration (seconds)     http.server.duration (ms)
http.route is the same key in both.

Mixed data: OR both keys in filters; in selects use
coalesce(nullif(SpanAttributes['http.response.status_code'], ''), SpanAttributes['http.status_code']).
Map values are strings ('' when unset): cast with toUInt16OrNull or toFloat64OrNull
(NULL when unset, so unset rows drop out) before comparing numbers.

Log severity: SeverityNumber is the reliable level (9-12 info, 13-16 warn, 17-20 error, 21-24 fatal).
SeverityText can be empty or any case, and older pipelines leave SeverityNumber at 0. Errors (SQL):
(SeverityNumber >= 17 OR (SeverityNumber = 0 AND match(lower(SeverityText), '^(err|fatal|crit|emerg|alert)'))).
Spans have no severity; StatusCode is 'Error' or 'STATUS_CODE_ERROR' depending on the exporter.
Match both: Lucene StatusCode:Error (unquoted is a substring match), SQL lower(StatusCode) IN ('error', 'status_code_error').

Log events: the EventName column (keyColumns.eventName) names the event. Browser SDK values:
browser.navigation (url.full), browser.user_action.click (browser.tag_name, browser.css_selector),
browser.console (browser.console.method; the message is in Body), browser.web_vital
(browser.web_vital.name = lcp|inp|cls|fcp|ttfb, browser.web_vital.value), browser.resource_timing,
exception. Browser fetch/XHR calls are client spans in the trace source.

Exceptions: log records carry LogAttributes['exception.type'], ['exception.message'],
['exception.stacktrace']. Spans record an exception as a span event, not an attribute:
has(Events.Name, 'exception') and Events.Attributes[indexOf(Events.Name, 'exception')]['exception.type']
(whereLanguage "sql").

Sessions: ClickStack SDKs send session.id; legacy browser data has ResourceAttributes['rum.sessionId'],
and legacy spans can also carry an unrelated app-level session.id, so prefer rum.sessionId when set.
Look up one session with one key, not an OR (an OR cannot use skip indexes before ClickHouse 25.12).`;
