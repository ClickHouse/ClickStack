# HyperDX Changelog

Release-level highlights across all HyperDX packages. Each entry is AI-generated
during the release and reviewed (and freely editable) in the "Release HyperDX"
PR — keep the `hyperdx-release-notes` comment marker intact when editing so your
edits survive regeneration. Per-package detail lives in each
`packages/*/CHANGELOG.md`.

## v2.50.0 — 2026-12-30

<!-- hyperdx-release-notes version=2.50.0 inputs=19b3e80e9d7b -->

**DocumentDB metadata and log severity colour bars**

The all-in-one image now keeps its metadata in DocumentDB on Postgres 18 rather
than the bundled MongoDB 4.0.5, which drops the SSPL licence and the critical
OpenSSL CVEs that came with it — but the new image cannot read MongoDB files
already sitting on your `/data/db` volume, so read the migration steps below
before you upgrade, and if you connect HyperDX to your own MongoDB, check
`MONGO_URI` against the driver update below as well. Log tables now show
severity as a colour bar in their first column by default, so the level of every
row reads at a glance — switch back to the text label from the table controls or
the "Severity" preference. Alert checking is also no longer stuck at ten queries
per ClickHouse connection: the new `CHECK_ALERTS_MAX_OPEN_CONNECTIONS` setting
lets you raise how many alert queries run at once on one connection, so a higher
`--concurrency` now actually takes effect. Agents working over MCP can silence
and unsilence alerts, and now reason about your telemetry using the
OpenTelemetry semantic-convention keys the ClickStack SDKs actually send.

### 💥 Breaking Changes

- **All-in-one metadata moves from MongoDB to DocumentDB**: the all-in-one image
  stores users, sources, dashboards and alerts in DocumentDB, which is MIT
  licensed and runs on Postgres 18, so the image no longer carries the SSPL
  licence or the critical OpenSSL 1.1.1k CVEs that came with the bundled MongoDB
  4.0.5. Metadata still lives on the `/data/db` mount, now under
  `/data/db/pgdata`, but the image cannot read the MongoDB files already there
  and refuses to start on a `/data/db` volume that holds them. Either move your
  metadata across once, or set `HYPERDX_ACCEPT_EMPTY_METADATA=true` to start with
  an empty database instead. To migrate:

  1. Stop the old container, then start its MongoDB on its own:
     `docker run -d --name old-mongod -v <volume>:/data/db --entrypoint mongod <old-image> --dbpath /data/db --bind_ip_all`
  2. Dump it with the 4.0 tools, since newer `mongodump` refuses MongoDB 4.0:
     `docker run --rm --network container:old-mongod mongo:4.0.5 mongodump --db hyperdx --archive > hyperdx.archive`
  3. Remove `old-mongod`, start the new image with the same `/data/db` volume and
     `-e HYPERDX_ACCEPT_EMPTY_METADATA=true`, and wait for the UI to load.
  4. Restore into it, then restart the container:
     `docker run --rm -i --network container:<new-container> mongo:7.0 mongorestore --uri "mongodb://hyperdx:hyperdx@localhost:10260/?authMechanism=SCRAM-SHA-256" --ssl --tlsInsecure --drop --archive < hyperdx.archive`

  The old MongoDB files stay in `/data/db` until you delete them.

- **The MongoDB driver is now 7.x, and `MONGO_URI` is stricter**: the API and app
  ship the 7.x MongoDB driver (CVE-2026-126837), so the session store needs a
  server compatible with MongoDB 4.4 or later. `MONGO_URI` can no longer contain
  `useNewUrlParser`, `useUnifiedTopology`, `authMechanism=MONGODB-CR`, or AWS
  keys and session tokens — with `MONGODB-AWS`, supply credentials through the
  environment or an IAM role instead. Check your connection string and your
  MongoDB version before upgrading.

### ✨ New Features

- **Log severity shown as a colour bar**: log tables now render each row's
  severity as a coloured bar in the first column by default, so the mix of levels
  in a result set is visible without reading every row. Switch back to the text
  label from the table controls or the "Severity" preference.
- **One "Options" menu on the results table**: the results table's row of toolbar
  icons is now a single "Options" menu, gathering the display toggles (severity
  colour bar, wrap lines) and the actions — generated SQL, CSV download and reset
  column widths — in one place above the results.
- **Raise how many alert queries run on one ClickHouse connection**: the new
  `CHECK_ALERTS_MAX_OPEN_CONNECTIONS` setting controls how many alert queries can
  run at once on a single connection — all alerts of a connection share one
  client, which opened at most 10 sockets, so no more than 10 alert queries ran
  at a time however high you set `--concurrency`. Leaving it unset keeps the
  limit of 10, and values above 1024 use 1024, the most `--concurrency` allows.
- **Silence and unsilence alerts over MCP**: an agent can now mute an alert that
  is firing and bring it back later without leaving the MCP server, so quietening
  a known-noisy alert mid-investigation no longer means a trip to the app.
- **A dashboard's default time range over the API and MCP**: the external v2 API
  and the MCP dashboard tools now read and write a dashboard's default time range
  (`savedDateRange`), so a dashboard you create or update from a script or an
  agent opens on the window you meant it to.
- **Reference a source's default select as `${src.select}`**: a data source
  variable now expands `${src.select}` to the default select of the log or trace
  source it points at, so a tile can follow whichever source the variable is set
  to without you spelling out that source's columns.
- **Narrow a variable's options with a name regex**: data source and connection
  dashboard variables now take a name regex, and the dropdown offers only the
  sources or connections whose name matches. The regex can reference other
  variables (`^$env-`), so one variable's options can follow another's
  selection, and the editor previews which options the regex matches as you
  type. Typing `$` in the values filter suggests the dashboard variables you can
  reference and shows the regex underneath with the current values filled in.
  Matching ignores case unless the regex is written as `/regex/`.
- **DaemonSet and StatefulSet filters on the Kubernetes dashboard**: the
  Kubernetes dashboard now has DaemonSet and StatefulSet filter dropdowns
  alongside Deployment, so you can narrow the view to those workloads the same
  way.
- **Clear all the columns on a search at once**: the search Columns editor takes
  a Clear all action, so starting a column set from scratch no longer means
  removing them one by one. Its layout has been tidied up alongside it.

### 🔧 Improvements

- **MCP guidance covers the OpenTelemetry semantic-convention keys**: the
  guidance now describes the semantic-convention attribute keys sent by the
  ClickStack SDKs, with fallbacks to the legacy names, and
  `clickstack_describe_source` adds a `usage.otelKeys` hint for trace and log
  sources — so an agent filters on the keys your telemetry actually carries
  instead of guessing at them.
- **Fetch and edit a single webhook over MCP**: `clickstack_get_webhook` looks up
  a webhook by ID, and `clickstack_save_webhook` can now change individual
  fields, leaving out the rest. Omitted fields are preserved, except when the
  destination changes — then omitted headers, query parameters and body are
  cleared.
- **MCP setup is easier to find in Team settings**: the "AI agents" page is now
  called "MCP" and sits in a new "AI" section near the top of Team settings, so
  connecting an agent no longer means hunting through the settings list for it.
- **Excluding a Map value now uses the KV items index**: excluding values from a
  Map key — in the search sidebar's excluded values, dashboard filters,
  `$__filters` and a typed `where` — now renders as `NOT has(<items>, ...)`
  rather than `Map['k'] NOT IN (...)`, so the text index can answer the query
  without reading the Map's data, which `NOT IN` could never use it for.
- **Avatars, labels, titles, badges, radios and hover cards follow the ClickHouse
  design system**: avatars, input labels, headings, badges, radio buttons, hover
  cards and plain dividers across the app are now drawn with the Click UI
  components rather than the older Mantine ones, so they match the rest of
  ClickHouse's interfaces.
- **The dashboard header matches the rest of the app**: the dashboard detail
  header now follows the shared page layout — the editable name sits in the
  breadcrumb and the created and updated details move into an info popover — and
  dashboard and saved search header actions share one compact style. The shared
  page header is also shorter, 48px rather than 60px, and the ClickHouse
  dashboard's controls row now stays pinned while the page scrolls, matching the
  other dashboard pages.
- **A compact granularity picker on dashboards**: the granularity picker's labels
  are now shortened to `Auto`, `30s`, `1m`, `1h`, `1d` and so on, with a
  "Granularity" tooltip on hover, so the picker fits in the dashboard toolbar.
- **Dashboard import lists sources and connections in a familiar order**: the
  data source and connection dropdowns in the import "Map data" step are now
  sorted the same way as the search source picker, so the entry you are looking
  for sits where you expect it.

### 🐛 Bug Fixes

- **"All" on a SQL query dashboard filter no longer matches everything when the
  query returns nothing**: a filter whose options query came back empty behaved
  as though every value were selected, so tiles ran completely unfiltered. Tiles
  that use the variable, and other filters' queries that need its options, now
  show an error instead, and an MCP tile run fails only the tiles that use it.
- **Gauge metrics take the latest point in each bucket**: gauge metric charts,
  alerts and MCP queries now pick each time bucket's value by timestamp. Before,
  the bucket took whichever row ClickHouse happened to read last, so the same
  query could return different values depending on insert order until background
  merges caught up.
- **Rows open when an alias reads more than one JSON path**: an alias expression
  that read several JSON paths failed to open its row, because the alias map
  restored only the last JSON replacement in the expression. Every replacement is
  now restored.
- **Login works when MongoDB starts after the API**: the session store now
  connects as soon as the API's own MongoDB connection succeeds, so a deployment
  where MongoDB comes up second no longer returns 500 from login and registration
  until the API is restarted.
- **The app server no longer leaks memory proxying API requests**: the app server
  built a fresh `/api/*` proxy for every request instead of reusing one, so its
  memory use climbed steadily under traffic. It now reuses a single proxy.
- **MCP examples that returned errors or no rows now work**: the Lucene and
  StatusCode examples in the MCP guidance — `level:error`, unprefixed map keys,
  `_exists_` and `StatusCode:STATUS_CODE_ERROR` — have been corrected, and
  `clickstack_trace_waterfall` with `pickBy: "first_error"` now finds traces
  whose span status is `Error`.
- **MCP tools correct for a trace source's sample rate**: the MCP tools now
  account for the sample rate configured on a trace source, so the figures an
  agent reports back from a sampled source describe your actual traffic rather
  than just the rows that were kept.
- **Test webhook notifications link to your own deployment**: the notification
  sent when you test a webhook now links to this deployment's frontend
  (`FRONTEND_URL`) instead of hyperdx.io, so following the link from the message
  lands you in your own instance.
- **Editing a webhook keeps its query parameters**: changing a webhook's settings
  no longer drops the query parameters stored against it. Switching a webhook to
  a different service now asks for the full URL and no longer carries over the
  credentials stored for the old one, so the new destination is always spelled
  out in full.
- **Distributed tables with a `SETTINGS` clause resolve their local table**:
  HyperDX now finds the underlying local table of a Distributed table whose
  engine definition carries a `SETTINGS` clause, so sources built on one of those
  tables behave like any other.
- **One Terraform import file per download**: clicking the download button again
  while ClickStack is still refreshing the resource list no longer starts a
  second download, so you get a single import file rather than one per click. The
  resource selection also stays locked until the download finishes or fails, even
  if ClickStack goes offline part way through.
- **Table chart CSV downloads no longer stop at 4,000 rows**: exporting a table
  chart dropped every row after the first 4,000, so a CSV looked complete but was
  silently cut short. Exports now contain all the loaded rows, up to the table's
  10,000-row limit.
- **Adding a webhook from an alert no longer saves an empty webhook**: the "Add
  New Incoming Webhook" dialog now closes only once the new webhook has been
  selected on the alert. Previously it closed first, and picking the webhook by
  hand while the automatic selection was still pending cleared it again, so
  saving the alert failed with no webhook set.
- **HyperDX's own telemetry no longer records invite tokens or webhook URLs**:
  the traces, browser logs and session replays HyperDX records about itself no
  longer capture team invite tokens, and its traces no longer carry the URLs of
  Slack and generic webhooks — so the secrets held in those links stay out of
  your telemetry.
- **Login response times no longer reveal whether an email has an account**: a
  failed login for an address with no account now takes as long as one with the
  wrong password, so the timing of a rejected attempt no longer tells an attacker
  which addresses are registered. Password login runs on the maintained
  `passport-local-mongoose` package rather than a fork, which also drops the
  deprecated `scmp` package from the image.

### 📦 Build / Packaging

- **Node dependencies with published advisories updated**: the API and app now
  ship patched releases of undici, axios, semver, cross-spawn, mongodb and
  others, clearing the known advisories against those packages in the images you
  deploy.
- **Next.js and bowser updated for published advisories**: the app and API now
  ship Next.js 16.5.3 and bowser 2.15.1, picking up the fixes for the security
  advisories published against both packages.
- **Deprecated packages dropped from the published packages**: the API, the CLI
  and `@hyperdx/common-utils` no longer ship the deprecated
  `@clickhouse/client-common` and `@opentelemetry/sdk-trace-base` 2.12.0
  packages, so they fall out of your dependency tree when you install or upgrade.

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.49.0 → 2.50.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/api/CHANGELOG.md#2500)
- `@hyperdx/app` 2.49.0 → 2.50.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/app/CHANGELOG.md#2500)
- `@hyperdx/cli` 0.9.3 → 0.9.4 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/cli/CHANGELOG.md#094)
- `@hyperdx/common-utils` 0.38.0 → 0.39.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/common-utils/CHANGELOG.md#0390)
- `@hyperdx/otel-collector` 2.49.0 → 2.50.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/otel-collector/CHANGELOG.md#2500)

<!-- /hyperdx-package-list -->

## v2.49.0 — 2026-12-14

<!-- hyperdx-release-notes version=2.49.0 inputs=451a0d1e6710 -->

**Search column edits and replay seeking mode**

The Columns and Sort popovers on the search results table now edit the search
itself: pick the columns you want and the order you want them in, and the
search's `SELECT` and `ORDER BY` change with them, so you can reshape a result
set without dropping into the query editor. Session sources also take a new
compatibility mode for seeking, which keeps pages built with CSS-in-JS libraries
from losing their styles when you jump forward through a replay. Agents talking
to the MCP server can now delete alerts and saved searches as well as create
them. Generated queries also quote table and field identifiers and escape filter
values, so a table, column or filter value whose text needs quoting no longer
produces broken SQL.

### ✨ New Features

- **Edit a search's `SELECT` and `ORDER BY` from the results table**: the Columns
  and Sort popovers on the results table now change the search's selected
  columns and sort order directly, so adding a column or re-sorting is a couple
  of clicks rather than a trip to the query editor. The table controls row has
  been tidied up alongside it.
- **A compatibility mode for seeking in session replay**: session sources take a
  new "Compatibility mode for seeking" setting, and with it on the replay player
  seeks without rrweb's virtual DOM — so a page styled with a CSS-in-JS library
  such as Emotion no longer loses its styles after you jump forward.
- **Delete alerts and saved searches over MCP**: new `clickstack_delete_alert`
  and `clickstack_delete_saved_search` tools let an agent clean up alerts and
  saved searches directly, without having to fall back to the REST API.

### 🔧 Improvements

- **More of the app reachable from Cmd+K**: the command menu now includes Service
  map, Saved searches, Dashboards, Dashboard templates, Import dashboard and the
  LLM preset dashboard, so you can jump to them without going via the sidebar.
  Alerts is hidden from the menu in local mode, where it isn't available.
- **The Service map Beta badge sits on the page**: the badge marking Service map
  as beta now appears on the page itself rather than next to the sidebar entry,
  so it is visible while you are using the feature.
- **`clickstack_describe_source` explains columns better**: describing a source
  now returns each column's comment and, where a column is materialised, the
  expression behind it, and raw SQL guidance steers agents towards materialised
  columns rather than digging into map keys — so a query an agent writes against
  your schema is both better informed and cheaper to run.

### 🐛 Bug Fixes

- **Generated queries quote identifiers and escape filter values**: table and
  field names are now quoted, and filter values escaped, in the SQL HyperDX
  generates in the app, the API and the CLI — so a table or column whose name
  needs quoting, or a filter value containing a quote, no longer produces SQL
  that fails or matches the wrong rows. Generated Lucene filters escape their
  values and field names the same way, so filtering on a value or a field whose
  text carries Lucene syntax now searches for what you clicked on.
- **`clickstack_describe_source` samples values from rollup sources, and says
  when it can't**: describing a source that has a KV rollup table now returns
  column value samples (`lowCardinalityValues`), which were missing for those
  sources, and where sampling comes back with nothing the response carries
  `samplingWarnings` instead of presenting an empty list as the column's real
  values — so an agent writing a filter knows whether it has actually seen the
  values.
- **A top-level `where` now filters every select item**: in `clickstack_table`
  and `clickstack_timeseries`, the top-level `where` applies to each select item
  even when that item has its own `where` written in a different language —
  previously such an item silently counted rows from every service. The
  `warnings` array that reported the mismatch is no longer returned.
- **PromQL results with thousands of series stay within the response size
  limit**: `clickstack_promql`, and `clickstack_query_tile` on a PromQL tile,
  kept the labels of every series after trimming the rows, so a query matching a
  few thousand series came back several megabytes long instead of around 50,000
  characters. The result now carries the rows that fit together with the labels
  of just those series, notes when the last series is cut partway, and suggests
  aggregating with `sum by ()` and ranking with `topk()` to see the series that
  matter.
- **Careers page job listings load from the Ashby board**: the careers page
  reads open roles from the ClickHouse Ashby job board instead of Greenhouse.

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.48.0 → 2.49.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/api/CHANGELOG.md#2490)
- `@hyperdx/app` 2.48.0 → 2.49.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/app/CHANGELOG.md#2490)
- `@hyperdx/cli` 0.9.2 → 0.9.3 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/cli/CHANGELOG.md#093)
- `@hyperdx/common-utils` 0.37.0 → 0.38.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/common-utils/CHANGELOG.md#0380)
- `@hyperdx/otel-collector` 2.48.0 → 2.49.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/otel-collector/CHANGELOG.md#2490)

<!-- /hyperdx-package-list -->

## v2.48.0 — 2026-12-09

<!-- hyperdx-release-notes version=2.48.0 inputs=3524c838815c -->

**"All" dashboard filters and exemplar overlays**

Static list and SQL query dashboard filters can now offer an "All" option, so one
selection runs every tile against every value the filter holds — `$variable` and
`$__filter` expand to all of them and `$__conditionalAll` becomes `1=1`, matching
Grafana. Time charts on metric and PromQL sources can now overlay exemplars —
individual trace-linked data points you can hover for trace metadata and open the
trace from — behind the `NEXT_PUBLIC_ENABLE_EXEMPLARS` flag and a per-chart
toggle. Team settings has been rebuilt as a sidebar with one page per setting and
a search box that jumps straight to an individual setting, alerts take an opt-in
"Re-notify every N minutes" setting so one that keeps firing no longer notifies on
every evaluation, and the alert details page is now enabled in every deployment,
so the `NEXT_PUBLIC_ENABLE_ALERT_DETAILS` flag that gated it is gone. This release
also closes an authentication gap in the preset ingestion API key added in
v2.47.0: if you set `ENABLE_INGESTION_API_KEY` on a deployment where no team had
been created yet, the collector's OTLP receiver accepted telemetry without any
authentication, so upgrade if you run the app image with that variable set.

### 💥 Breaking Changes

- **`NEXT_PUBLIC_ENABLE_ALERT_DETAILS` has been removed**: the alert details page
  (`/alerts/:id`) is now enabled in every deployment, so private, OSS and
  LogHouse environments get the same page cloud already had, and the flag that
  gated it no longer has any effect. Remove it from your deployment
  configuration; if you were leaving it unset to keep the page hidden, it is now
  reachable for everyone.
- **A quoted value after `>`, `>=`, `<` or `<=` now compares, so existing
  searches change results**: `Duration:>"100"` and
  `Timestamp:>"2024-01-01 10:00:00"` built `Duration > ''` plus a free-text
  search for the value, and now build the same SQL as the unquoted form. A saved
  search, dashboard tile or alert that uses the quoted form will return different
  results after upgrading: it compared the field to an empty string, which failed
  with a ClickHouse error on number, `Date` and `DateTime` columns and matched the
  wrong rows elsewhere — `<"…"` matched nothing, `>="…"` matched any row whose
  body contained the value — and it now compares the field to the value. Check
  anything that relies on the quoted form, alerts especially.

### ✨ New Features

- **An "All" option for dashboard filters**: turn on Include "All" option in a
  static list or SQL query filter's settings and its dropdown offers "All", which
  selects every option at once. With "All" selected, `$variable` and `$__filter`
  use every option and `$__conditionalAll` expands to `1=1`, matching Grafana. On
  a SQL query filter, "All" selects every option the query returns, up to 1,000 —
  above that tiles show an error, so add a `LIMIT` if your query can return more;
  tiles wait for the options to load before running, the options are refetched on
  every dashboard refresh so "All" picks up new values even when the filter's
  query ignores the time range, and if the options query hits its 30 s time limit
  the filter, the tiles using its "All" and MCP tile runs warn that the list may
  be incomplete. A SQL query filter set to "All" also gives other filters' options
  queries every option, as it already did for tiles, and those filters wait for
  the options to load; filters whose options queries reference each other in a
  loop that includes an "All" filter are disabled, with an error on the filters
  and their tiles, the filter editor won't save such a loop, and MCP warns on save
  and fails tile runs. The external API and MCP accept `allowAll` on both filter
  types and `all: true` on a saved filter value, an MCP tile run with "All" runs
  the filter's query to fill in its options, and the SQL query filter preview now
  shows the generated SQL for the full values query, with variables and macros
  filled in, and groups "All" with the other selection options.
- **A sidebar and a search box for team settings**: team settings now has a
  sidebar with one page per setting, and a search box that finds individual
  settings — "Parallelize queries when possible", for instance — and jumps to
  them, so you no longer have to know which tab a setting lived under. API keys
  and organisation API keys share one page, and old `?tab=` links redirect to
  the new pages.
- **Alerts can re-notify on an interval instead of every evaluation**: an alert
  takes a new opt-in "Re-notify every N minutes" setting
  (`renotifyIntervalMinutes`), and while it keeps firing it notifies at most once
  per interval — so a long-running incident no longer pages you on every check.
  Leave it unset and the alert behaves exactly as it does today, and resolve
  notifications are unchanged either way. The interval also holds through a missed
  evaluation: a failed query, a restarted check or a run longer than the interval
  leaves fewer breaching rows in the lookback, which dropped a firing alert with
  consecutive windows to PENDING, lost its last notification time and notified
  again as soon as it was ALERT again. A catch-up run covering an OK window and
  then a new breach counts as one incident, as it already did with a single
  window, and an incident that never reaches ALERT no longer sends a resolve
  notification.
- **Saved searches remember their time range**: a saved search now keeps the
  time range you selected — the past 1 day, say, or a live tail interval — and
  opens with it instead of always starting in live tail, so a search you come
  back to shows the window it was written for.
- **Organisation API keys can be restricted to one surface**: an organisation
  API key can now be limited to the MCP server or to the External API, so a key
  you hand to an agent can no longer call `/api/v2` and read connections that are
  hidden from agents. A key created without a restriction keeps working on both,
  as does a personal access key, so nothing changes for the keys you already
  have.
- **Tile text can reference data source and connection variables**: the text on a
  dashboard tile can now reference `DATA_SOURCE` and `CONNECTION` variables, so
  the words around a chart name the source or connection the dashboard is
  currently pointed at instead of being written for one of them, and the MCP
  dashboard tools expand those references in tile text as well, so an agent
  reading a tile sees the resolved values rather than the raw reference. Those
  variables also now carry field references, so what you write can reach the
  fields of the source a variable points at, and the new `sqlidentifier` variable
  format renders a value as a quoted ClickHouse identifier for the places SQL
  expects a table or column name rather than a literal.
- **More global variables for dashboard links**: a row-click link template can
  now use `{{__from}}`, `{{__to}}`, `{{__timezone}}`, `{{__url_time_range}}` and
  `{{__all_variables}}`, along with a
  `{{formatDate <value> "iso"|"seconds"|"ms"}}` helper, so an external link
  carries the time range you were reading. A dashboard link can also set a
  destination filter by variable name (`kind: "variableTemplate"`), which lets a
  static list filter be prefilled, and can carry the current dashboard's filters
  over with `includeCurrentFilters`. Markdown tiles expand `$__from`, `$__to`,
  `$__timezone`, `$__url_time_range` and `$__all_variables`, and a new
  `${var:url}` format URL-encodes a variable's value.
- **Share a single dashboard tile by link**: a tile opened fullscreen is now held
  in the dashboard's URL, so you can send someone that one tile rather than the
  whole dashboard. `fullscreenTileId` names the tile, and `fullscreenFrom`,
  `fullscreenTo` and `fullscreenGranularity` carry the range and granularity you
  picked inside the fullscreen view, separately from the dashboard's own. Opening
  the link lands on that tile in fullscreen, browser back and forward step
  through the view, and the dashboard's other URL parameters are kept.
- **Pick a dashboard's live mode refresh interval**: live mode no longer refreshes
  on a fixed cadence — you can choose an interval from 30 seconds up to the
  default for the dashboard's time range, so a wall-mounted dashboard can poll
  as often as you actually need it to.
- **Filter a dashboard from a pie slice or a bar**: clicking a slice on a pie
  chart or a bar on a bar chart now adds that value to the dashboard's ad hoc
  filters, so you can narrow every tile to the series you just spotted instead of
  writing the filter out yourself.
- **MCP query results report what they cost, and pattern mining can read just the
  start of each body**: `clickstack_query_tiles` now reports each tile's wall time
  as `elapsedMs`, plus the rows and bytes read for builder and SQL tiles, and
  PromQL results from `clickstack_promql` and `clickstack_query_tile` carry
  `elapsedMs` too — so an agent working through a dashboard can tell which tile is
  the expensive one rather than guessing. `clickstack_event_patterns`,
  `clickstack_emerging_signals` and `clickstack_describe_source` report theirs as
  `statistics` — `elapsed`, `rows_read`, `bytes_read` and `queries`, summed over
  every ClickHouse query a single call made. The two pattern tools also take a new
  `maxBodyChars` argument that truncates each body in the query itself, so long
  stack traces and dumps collapse into patterns you can drill into instead of each
  one looking unique.

### 🧪 Experimental

- **Exemplar overlays on metric and PromQL time charts**: a time chart on a
  metric or PromQL source can overlay exemplars — individual trace-linked data
  points — with the "Show exemplars" toggle in the chart editor's display
  settings. Hovering a marker shows the exemplar's own value and time plus trace
  metadata from a trace source you nominate, with a button to open the trace.
  Markers are sampled the way Grafana samples them: bucketed at the chart's
  granularity, keeping the slowest trace in each bucket plus any further trace
  more than 2σ below it, so the overlay shows the shape of the latency
  distribution rather than tracing the top of the chart. A marker sits at the
  trace's own measurement, so it is only drawn where that is honest — a single
  non-ratio histogram series with no group by, aggregated in a way that leaves
  the axis on the observation scale, or for PromQL an expression that plots a
  duration — and markers outside the rendered window, or below a fitted y-axis
  floor, are dropped rather than moved, with the count surfaced on the chart.
  Off for the whole deployment unless you set `NEXT_PUBLIC_ENABLE_EXEMPLARS`,
  and off per chart until you turn the toggle on; how many markers a chart draws
  is the team setting Max Exemplars per Chart.
- **Exemplar settings on API- and agent-authored tiles**: `enableExemplars` and
  `exemplarTraceSourceId` are now accepted on line and stacked-bar tiles through
  the external v2 API and the MCP dashboard tools, survive the tile conversion in
  both directions, and are documented in the OpenAPI spec — previously they
  validated on write and were dropped before persistence, so they could not be
  set through any surface. `exemplarTraceSourceId` has to be an ObjectId naming a
  source that exists for your team and is actually a Trace source, so a tile can
  no longer save cleanly with every marker's "view trace" link pointing nowhere.

### 🔧 Improvements

- **Filters on Map keys use the key=value index**: an ad hoc or dashboard filter
  on a Map key renders as `toString(Map['k']) = 'v'`, a shape the
  `has(<items>, ...)` rewrite skipped, so the query decoded the whole Map for
  every row it read. Those filters now go through the Map's KV items index like
  the rest, as do SQL filters expanded by `$__filters` in raw SQL tiles and SQL
  query dashboard filters, which Lucene filters already did. Where `$__filters`
  sits somewhere the items column is out of scope — above a `SELECT *` subquery,
  say — the query is retried with the previous Map subscript form.
- **Filter value lookups no longer tie up a connection**: the search filter panel
  started every batch of filter value text index reads at once, so on a slow
  service a single page load held about ten proxy requests open per Map column.
  At most four of those reads now run at a time per connection in each browser
  tab or API process, leaving room for the queries you are actually waiting on.
- **A filter bar you can order, with long selections collapsed**: the edit filters
  modal now shows up/down controls on each filter, and the order you set there
  drives both the modal list and the filter bar, so the filters you reach for most
  can sit first instead of wherever they happened to be created. Every dashboard
  filter type also hides the selected values past the first three behind a
  "+N more" toggle, as ad hoc filters already did, so a filter with many
  selections no longer stretches the bar down the page. The dashboard's warning
  banner has gained a "Remove ignored values from URL" button as well, so filter
  values in the link that the dashboard can't apply can be cleared without
  editing the URL by hand.
- **Stacked bar charts draw only the series that fit**: a stacked bar chart now
  draws as many series as fit in 1,500 bars by default, rather than working
  through every one of them, and the hidden-series warning counts the series past
  that draw limit — so a high-cardinality group by renders instead of grinding.
- **Row lookups make better use of the ClickHouse filesystem cache**: opening a
  row now reads from the filesystem cache when the row is already there, and
  without filling the cache with data nothing else is likely to read — so the
  lookup is cheaper where it can be, and doesn't push out the data your queries
  do depend on.
- **Claude Sonnet 5.5 is the default for the Anthropic assistant**: the
  assistant now uses Claude Sonnet 5.5 by default, and its rates are included in
  the LLM cost estimates, so those estimates stay accurate on the new default.
- **A quiet grouped alert reads far less history on each tick**: a due grouped
  alert whose threshold a value of 0 does not breach now reads only its last
  evaluation's history rows — one per group — instead of every row in the
  lookback window, so an alert with many groups that is sitting at zero costs
  much less to evaluate.
- **Alerts are blocked on tiles whose text references a variable**: a dashboard
  tile whose text references a data source or connection variable can no longer
  have an alert saved on it. What such a tile reads depends on the variable
  selection in front of you, which an alert check has no way to pin down, so the
  tile is refused when you set the alert rather than leaving you with one you
  can't rely on.
- **Fit a search results column to its content**: double-click a column's resize
  handle in the search results table to size it to what it holds, instead of
  dragging the handle until it looks about right. A fitted column stops at 600px
  or half the visible table width, and the last column goes back to filling the
  table. The row above the results also leads with the group by now, followed by
  the result count and a shorter `2,895 rows scanned · 216ms` summary, with the
  actions on the right.
- **The ClickHouse server version is easier to get at**: every connection's
  ClickHouse server version is now included in the "Copy debug info" report, so
  the version is in the detail you paste into a support thread rather than
  something you have to go and ask ClickHouse for. HyperDX's own ClickHouse proxy
  spans record it too, as `hyperdx.clickhouse_proxy.clickhouse.version`, so query
  errors and latency can be compared either side of a ClickHouse upgrade when you
  monitor your own deployment.

### 🐛 Bug Fixes

- **The preset ingestion key is enforced before a team exists**: with
  `ENABLE_INGESTION_API_KEY` set and no team created yet, the app image's OTLP
  receiver accepted data without authentication, so anyone who could reach the
  endpoint on a fresh deployment could write to it. The receiver now requires the
  `INGESTION_API_KEY` you set, so a collector pointed at a brand-new deployment
  has to present that key.
- **Unauthenticated requests are limited before they cost anything**: an email
  address can now make at most 10 failed password login attempts every two
  minutes, so a password is no longer open to being guessed at full speed. Request
  bodies are also read only once the caller is known — an anonymous request could
  make the API parse up to 32 MB of body before it answered 401 — and public
  routes such as login and register accept bodies up to 100 KB, while signed-in
  users and API keys keep the 32 MB limit.
- **Local mode keeps ClickHouse credentials out of the query string**: in local
  mode, when ClickHouse is on the same origin as the UI — as it is where
  ClickHouse itself serves the ClickStack UI at `/clickstack` — the username and
  password were always put in the query string, where proxy and load balancer
  access logs recorded them. Those credentials now stay in the `Authorization`
  header instead, so they are no longer written to logs along the way.
- **Alert notifications reach webhooks and Slack**: generic and incident.io alert
  webhooks went out as `User-Agent: undici`, which some receivers' firewalls
  reject with a 403; they now send `ClickStack-Alerts/<version>`, and a
  User-Agent you set in the webhook's own headers still takes precedence. An
  alert whose message ran past Slack's 3,000-character limit for a block failed
  to send at all, so the notification you were relying on never arrived; those
  alerts now notify Slack successfully.
- **Aliased columns sort and filter, and a non-timestamp sort orders the whole
  range**: clicking a formula, group-by or multi-series metric alias in a table
  chart did not sort by it, because the aliased column was not matched to the
  underlying series, and a filter applied from a search results column whose
  alias contains a dot — "user.id", say — did not filter correctly; both now
  follow the column you picked. A search whose leading sort key isn't the
  timestamp was also still queried in time buckets, which orders rows within each
  bucket rather than across the range you asked for, and now runs without time
  bucketing so the sort you picked applies to the whole result.
- **Time charts label every x-axis tick with its date, and zero-value points
  drill down to zero**: a time chart bucketed by a day or longer repeated the time
  — `00:00:00` — on every tick after the first, leaving you to count buckets to
  work out which day you were looking at, and finer buckets over a range spanning
  more than a day (the last 7 days at 12 hour granularity, say) repeated only the
  time of day. Each tick now shows its date, and a bucket that doesn't start at
  midnight in the display time zone shows the date and the time. Clicking a point
  whose value was 0 also searched every event in that time bucket rather than the
  ones it was drawn from, and now filters to events with a value of 0, as it
  already did for every other value.
- **Shared Chart Explorer and temporary dashboard links survive being pasted**:
  the URL state for Chart Explorer and temporary dashboards is now
  percent-encoded, so a link you send through Slack or Teams, or paste into a
  terminal, arrives whole instead of being cut short at the first character the
  receiving app won't carry.
- **Smaller fixes around pickers, modals and source settings**: the time picker
  now closes on a click outside it or on Escape, instead of staying open over the
  row side panel you get from clicking a search result; a tile's alert button
  opens the tile editor with the alert panel already showing, on the tile's
  existing alert or on a new one, rather than an editor where "Add alert" had to
  be clicked again; the "discard unsaved changes" confirm opens above the edit
  alert modal instead of behind it, where it left the modal impossible to close;
  adding or removing a table column no longer refetches the search histogram
  above it; and the metric explorer, with the metric name, attribute and
  Kubernetes facet lookups behind it, now uses the query settings configured on
  the source.
- **Accessible names and contrast in the collapsed nav and onboarding checklist**:
  with the side nav collapsed to icons, the page links and the logo link had no
  text, so screen readers announced each of them only as "link", and the Help
  button was announced only as "button" — or as "New updates available" when a
  release was unseen; the labels now stay in the page, visually hidden. The
  onboarding checklist's step circles are also drawn with more contrast, and the
  first incomplete step is no longer singled out, since you can start whichever
  step you like.
- **PromQL works on ClickHouse 26.11 and no longer exhausts memory on large
  tables**: a label lookup with `match[]` failed on ClickHouse 26.11, which
  requires the `return_columns` argument of `timeSeriesSelector()`, and now passes
  it. PromQL queries on the `table-function` backend are capped with
  `max_result_bytes` (8 MB) as well as `max_result_rows` — each row there is a
  whole series, so the row limit on its own let a single wide range query return a
  body large enough to exhaust the API's memory, and such a query now fails with
  "Limit for result exceeded". The MCP tool `clickstack_describe_source`, pointed
  at a PromQL source over a ClickHouse TimeSeries table, reads metric names from
  the tags table with no time window rather than running out of memory, and lists
  label names for a single metric when you pass the new `metricName` argument.
- **Emerging signals no longer reports one pattern as both new and gone**: the
  MCP tool `clickstack_emerging_signals` mines both windows in a single Drain
  tree, in a fixed order with the baseline first, and compares them by cluster,
  so a token that is constant in one window and varies in the other no longer
  splits a pattern into one "new" entry and one that has gone. A new message that
  Drain merges into a baseline pattern is reported as `new_variant` rather than
  hidden by the merge, a baseline message that stops while the rest of its
  pattern carries on is reported as `gone_variant`, and the baseline window
  excludes its end, so a row on the boundary is counted once.
- **MCP dashboards round-trip, chained queries share a budget, and unknown
  arguments are rejected**: a filter from `clickstack_get_dashboard`, or a tile
  from `clickstack_get_dashboard_tile`, could not be passed back unchanged to
  `clickstack_save_dashboard` or `clickstack_patch_dashboard`, because the output
  carried filter fields the save schema rejects; MCP output now leaves out the
  fields a filter type fixes to one value, and `clickstack_patch_dashboard`
  accepts an optional `tile.id`, which must match `tileId`. The trace waterfall,
  service health and search denoise tools each gave every query in their chain the
  full per-query time limit, so they could take up to four times that limit and
  outlast an MCP client's request timeout — 60 seconds by default in the MCP SDK —
  and each later query now gets only the time left, with any query still running
  when the budget runs out aborted. An argument a tool doesn't define was also
  silently ignored, so a misspelt name left the tool answering a different
  question on its defaults; such a call is now rejected.

### 📦 Build / Packaging

- **Alpine security fixes in the HyperDX image**: the image now runs
  `apk upgrade` as it is built, so it carries the Alpine security fixes — OpenSSL
  and zlib among them — released after the Node and ClickHouse base images were
  built. Node also moves from 22.23.4 to 22.23.5 in the image and in `.nvmrc`.

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.47.0 → 2.48.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/api/CHANGELOG.md#2480)
- `@hyperdx/app` 2.47.0 → 2.48.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/app/CHANGELOG.md#2480)
- `@hyperdx/common-utils` 0.36.1 → 0.37.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/common-utils/CHANGELOG.md#0370)
- `@hyperdx/otel-collector` 2.47.0 → 2.48.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/otel-collector/CHANGELOG.md#2480)

<!-- /hyperdx-package-list -->

## v2.47.0 — 2026-11-23

<!-- hyperdx-release-notes version=2.47.0 inputs=ef75e537752a -->

**RED metrics and a duration heatmap for traces**

Trace search now opens on RED metrics — Throughput, Errors and Duration — in
place of the single count histogram, so you can see how a service is behaving
before you read a single span. A RED/Heatmap switch sits alongside them, swapping
the three charts for the duration distribution over time, and whichever view you
pick is kept in the URL so a reload or a shared link reopens it. Loading filter
keys and values on large tables is a great deal faster and lighter on memory,
and the collector's schema migration now gives the seeded tables much larger text
index dictionary blocks on ClickHouse 26.6 and later. A SQL query dashboard
filter can also now take a source, so its SQL can use `$__sourceTable` and
`$__filters` the way raw SQL tiles do. Note before upgrading that changing a
ClickHouse connection's host now requires you to supply its password again.

### 💥 Breaking Changes

- **`NEXT_PUBLIC_ENABLE_ADHOC_FILTERS` has been removed**: ad-hoc filters are now
  generally available and always on, and the flag no longer has any effect.
  Remove it from your deployment configuration; if you were leaving it unset to
  keep ad-hoc filters hidden, they will now be visible to everyone.
- **Changing a connection's host requires its password**: updating a
  connection's host without sending its password used to keep the stored
  password, so that password was then sent to the new host on the next query.
  Both `PUT /connections/:id` and `PUT /api/v2/connections/:id` now return 400 in
  that case, so anything that edits a connection's host — a provisioning script,
  say — has to send the password with it. The connection form asks for the
  password when you edit the host and shows the API's error message, and
  Prometheus endpoints, which never use the stored password, have it cleared
  instead.

### ✨ New Features

- **RED metrics above trace search results**: Throughput, Errors and Duration
  charts replace the count histogram on trace searches. The three share a synced
  hover cursor, Errors toggles between rate and volume, and clicking a status
  series on the volume chart filters the results. Logs and other sources keep the
  existing histogram.
- **A duration heatmap for trace search**: a RED/Heatmap switch on the trace
  search results view shows the duration distribution over time as the same tile
  your dashboards render, so you can spot a slow tail without building a chart
  for it. The choice is kept in the URL, so a reload or a shared link reopens the
  same view.
- **SQL query dashboard filters can take a source**: a SQL query filter can now
  pick a source on its connection, or a data source variable, and can do so on a
  connection variable too. With one chosen, its SQL can use `$__sourceTable` and
  `$__filters`, which applies the dashboard's filter selections for that source
  just as raw SQL tiles do. The external API and MCP read and write it as
  `sourceId`.
- **Saving a temporary dashboard keeps its content**: a temporary dashboard now
  saves with its content intact, so work you started on an ad hoc dashboard
  carries over when you decide to keep it.
- **Silence and unsilence alerts through the external API**: `POST` and
  `DELETE /api/v2/alerts/{id}/silenced` now silence an alert and lift that
  silence again, so a planned maintenance window can quieten an alert from a
  script instead of someone clicking through the UI.
- **A preset ingestion API key on the app image**: the app image ignored
  `INGESTION_API_KEY`, so an external collector had to use the team's generated
  key, which changes whenever the team is recreated. Set
  `ENABLE_INGESTION_API_KEY=true` on the API and a key you choose is accepted
  alongside the team key, so a collector's configuration survives the team being
  recreated. Behaviour is unchanged while the variable is unset.

### 🔧 Improvements

- **Larger text index dictionary blocks on the seeded tables**: on ClickHouse
  26.6 and later, the collector's schema migration now sets
  `text_index_dictionary_block_size = 8192` on `otel_logs`, `otel_traces` and
  `hyperdx_sessions`, where the default is 512, making each part's text index
  sparse index 16x smaller. Reading filter values loads that index for every part
  on every read, and on a 537M-row table even 4,096-token blocks made those reads
  about 10x cheaper per part, searches for a rare attribute value 3-7x faster and
  searches for a common value 10-30% faster. Existing installs get it too — new
  parts use the larger blocks and existing parts keep theirs until they are
  merged — while a table that already sets the setting is left alone. If you
  manage these tables yourself, turn the change off with
  `HYPERDX_OTEL_EXPORTER_SET_TEXT_INDEX_BLOCK_SIZE=false`; ClickHouse 26.2–26.5
  has no such setting and keeps 512-token blocks.
- **Filter values arrive most frequent first on large-block text indexes**: for a
  Map key=value text index with dictionary blocks of 2,048 or more — what the
  collector's migration now sets — "all values" lookups read each key separately,
  in parallel queries of at most 10 keys, and stop after 20,000 tokens per key,
  so a key with a value per row such as a request ID or UUID can no longer hold
  up the others. A capped list now holds the most common values, most common
  first, rather than the alphabetically first ones. Indexes with smaller blocks,
  including ClickHouse's default of 512, keep the previous query shape but also
  run in parallel queries of at most 10 keys, so a cut-off affects at most nine
  other keys, and text indexes on plain columns likewise return their most
  frequent values.
- **Text index lookups read 20 parts rather than every part**: map key discovery
  and "all values" lookups read the index dictionary of every part in the time
  range, which is slow on tables with many parts, and now read the 20 parts
  closest to the median size instead. Log and trace sources can change the count
  with the new "Map key index parts" setting (`mapKeyIndexMaxParts`) and which
  parts are read with "Map key index part size" (`mapKeyIndexPartSelection`:
  median, smallest or largest). "Load more" on a single filter key still reads
  every part in the time range.
- **The search page loads its filter keys and values faster**: the filter panel,
  search bar and group-by each sent their own read for the same Map keys when the
  page opened, which on large tables can use several GiB of memory apiece;
  concurrent requests for the same keys now share one query. In exact mode,
  several keys on one Map column are read with a single `groupUniqArrayMap`, and
  plain columns and each Map or JSON column are queried separately so a slow
  attribute map doesn't hold up the rest.
- **"Filter Keys Fetch Limit" goes up to 10,000**: the team setting's input
  stopped at 1,000 keys per column and now accepts up to 10,000. Map key
  discovery returns up to the setting's value per Map column, and never fewer
  than 1,000.
- **A team-wide default for the search filters' "Show All Values" setting**: a
  team can now set the default mode — All or Exact — for the search filters,
  so everyone starts from whichever suits your tables instead of changing it
  themselves on each visit.
- **Autocomplete in the SQL query filter editor**: the editor for a SQL query
  dashboard filter now suggests the tables and columns of the selected
  connection's sources, the same way the Raw SQL tile editor does, so you can
  write a values query without going to look up a column name.
- **A clearer name for the "Queried values" filter type**: the dashboard filter
  type formerly called "Queried values" is now "SQL expression values", which
  separates it from "SQL query values" and "PromQL label values".
- **Sidebar layout icons for the search filters panel**: showing and hiding the
  search filters now uses the sidebar layout icons, so the control reads as a
  panel toggle at a glance.
- **Field backgrounds sit properly on dark popovers**: in dark mode the field
  background now carries opacity, so it works over whatever is behind it — a
  popover, for instance — rather than resolving to a solid colour through a
  Click UI token. It is set directly in the theme tokens.
- **Alert checks read far less history on each tick**: the check-alerts task no
  longer scans seven days of alert history for every alert on every tick — a
  one-row lookup skips alerts already evaluated in the current window and gives a
  non-grouped alert its previous state, and a grouped alert scans only a window
  the size of its own interval. Deployments carrying a long alert history should
  see each tick do noticeably less work.
- **MCP query tools explain `hasToken()` separator errors**: a SQL filter calling
  `hasToken()` with a needle containing `_`, `-`, `.`, `@`, `:` or a space fails
  in ClickHouse with "Needle must not contain whitespace or separator
  characters". The query tools now append a hint — reach for a Lucene term, or in
  SQL `position()` for the exact term, with `hasAllTokens()` as an optional
  text-index speed-up — and the `whereLanguage` description warns about it, so an
  assistant can correct the query rather than relaying an opaque failure.
- **Failed ClickHouse proxy requests are categorised in HyperDX's own
  telemetry**: a request that fails through the ClickHouse proxy now carries an
  `error_category` on its server span and on the `clickhouse_proxy.query` SLI,
  including the errors ClickHouse writes after it has already returned a 200. The
  span also records the upstream status, the ClickHouse error code and type, and
  the body of upstream errors that carry no ClickHouse code, so proxy failures
  can be told apart when you monitor your own deployment instead of arriving as
  one undifferentiated error count.

### 🐛 Bug Fixes

- **Filters on native JSON column keys survive a second filter**: adding another
  filter, or clicking "Load more" on a filter, no longer rewrites an earlier
  filter on a key inside a native JSON column to `col['key']` — a form ClickHouse
  rejects with `Illegal type Dynamic of argument of function in`, or
  `First argument for function 'arrayElement' must be array, got 'JSON'` on older
  versions.
- **"Add to Filters" matches values inside JSON arrays**: filtering on a value in
  an array in a native JSON column now uses 1-based array subscripts such as
  `events[1]` rather than quoted keys such as `events.0`, so the filter matches
  rows instead of silently returning none. Arrays inside a JSON string — a String
  `Body` column, for example — are handled the same way.
- **Changing a dashboard filter's type no longer blocks the save**: switching a
  filter from "PromQL label values" to another type used to fail with "Select a
  PromQL source", because the old type's validation still applied. The save now
  goes through.
- **An edited Order By on a chart table is the one that runs**: a chart in table
  form now orders by the Order By you edited, instead of falling back to the last
  column header you sorted by.
- **Gauge and sum metric charts can be grouped by a time expression**: a table,
  pie or bar chart on a gauge or sum metric grouped by an expression over the
  time column, such as `toStartOfHour(TimeUnix)` or `toDate(TimeUnix)`, failed
  with `Unknown identifier TimeUnix`, because the bucketed CTE the outer query
  reads did not carry the time column. `TimeUnix` now resolves to each metric
  bucket's start when the group-by references it, so the values match the same
  chart without the time group-by.
- **`min` and `max` on a time column return the real earliest and latest time**:
  taking `min` or `max` of a Date, DateTime or DateTime64 column such as
  `Timestamp` returned 0, because every aggregation cast its value to Float64
  first. Tables, number tiles and the MCP `clickstack_table` tool now give you the
  timestamp itself, while line, bar, pie and other charts, ratios, formulas and
  number tiles with several series keep the numeric cast.
- **`clickstack_search` returns the rows it found instead of timing out**: the
  MCP search tool now scans newest-first over the same progressive time windows
  as the search page, under a 25 second budget. When the budget runs out you get
  the rows found so far plus a `partial` block — the range you asked for, the
  range fully covered, and the window that was cut off — and a hint for the next
  call, rather than a failure after 30 seconds.
- **The same log line is no longer split into one pattern per day**: the MCP
  `event_patterns` and `emerging_signals` tools, search denoise and the CLI now
  mask the date part of a timestamp — weekday, day, month and year — to `<DATE>`
  before mining, so a dated line recurring across days, months or years lands in
  one template rather than appearing as one "new" pattern and one that has gone.
  Times and ids are left unmasked and lines within a single day group as they did
  before, except that klog lines with differing severity letters are no longer
  merged, and the `event_patterns` drill-down still matches the events its
  pattern describes. The web app's Event patterns view uses its own
  configuration and is unchanged.

### 📦 Build / Packaging

- **Security fix in the collector's migration tool**: the migration tool now
  builds against `clickhouse-go/v2` v2.51.0, which pulls in
  `github.com/andybalholm/brotli` v1.2.7 and fixes GO-2026-6888
  (CVE-2026-111497), a denial of service in the brotli decompressor.

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.46.0 → 2.47.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/api/CHANGELOG.md#2470)
- `@hyperdx/app` 2.46.0 → 2.47.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/app/CHANGELOG.md#2470)
- `@hyperdx/cli` 0.9.1 → 0.9.2 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/cli/CHANGELOG.md#092)
- `@hyperdx/common-utils` 0.36.0 → 0.36.1 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/common-utils/CHANGELOG.md#0361)
- `@hyperdx/otel-collector` 2.46.0 → 2.47.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/otel-collector/CHANGELOG.md#2470)

<!-- /hyperdx-package-list -->

## v2.46.0 — 2026-11-18

<!-- hyperdx-release-notes version=2.46.0 inputs=d9a37b017d91 -->

**Data source variables and pattern filters**

Dashboards can now take data source and connection variables, so a single
dashboard can be pointed at a different source or ClickHouse connection — raw
SQL tiles and SQL query filters included — instead of being duplicated once per
source. Event Patterns gains "Filter for this pattern" and "Exclude this
pattern" buttons, so you can narrow a search to a pattern — or hide it — across
every event in the time range rather than the sampled rows alone. Ad hoc
dashboard filters gain an `IN` operator and can now be created, read and updated
through the external API and the MCP dashboard tools; note before upgrading that
every ad hoc filter now broadcasts and its name is only an identifier, so a
query that referred to it as a `$variable` no longer picks up its value. Log and
trace sources can now carry an optional "Row key expression", so the side panel
looks a row up using exactly the columns you nominate instead of guessing keys
from table metadata, and one MCP tool is renamed:
`clickstack_trace_top_time_consuming_operations` is now
`clickstack_trace_top_time_consuming_ops`. The app and collector images also
clear their critical CVEs, which drops the unused `goose` binary — a custom
entrypoint that called it needs to call `migrate` instead — and the collector
base moves up to v0.165.0, which changes the names of the Kubernetes attributes
it emits.

### 💥 Breaking Changes

- **Ad hoc filters always broadcast, and are no longer `$variable`s**:
  broadcasting is now always on for an ad hoc filter (`isBroadcastEnabled:
  true`), so one that had it switched off now applies wherever its sources are
  used, and the filter's name is only a unique identifier — it is no longer
  declared as a `$variable`. Check whether a tile query or another filter on
  your dashboards refers to an ad hoc filter by its `$name` before you upgrade,
  because that reference no longer resolves to it.
- **The MCP trace operations tool has a shorter name**:
  `clickstack_trace_top_time_consuming_operations` is now
  `clickstack_trace_top_time_consuming_ops`. The old name was the longest tool
  name the server offered and exceeded the tool-name length limit some MCP
  clients enforce, so anything calling the tool by its old name needs to switch
  to the new one.
- **`goose` is no longer in the app and collector images**: the unused `goose`
  binary has been dropped as part of clearing the images' critical CVEs. A
  custom entrypoint that called `goose` directly should call `migrate` with the
  same schema directory instead, otherwise it will fail at startup with the
  binary missing.
- **`k8sattributes` emits the stable Kubernetes semantic conventions only**: pod,
  node and namespace `labels.*` and `annotations.*` are now `label.*` and
  `annotation.*`, and `container.image.tag` is now `container.image.tags`, so a
  dashboard, alert or saved search that matches the old attribute names stops
  matching once you upgrade the collector. Set
  `OTEL_AGENT_FEATURE_GATE_ARG=--feature-gates=-processor.k8sattributes.DontEmitV0K8sConventions`
  to keep emitting the legacy names alongside the new ones while you migrate.
- **The OpAMP supervisor refuses to start with `reports_remote_config`**: the
  custom OTel Collector base moves from contrib v0.155.0 (core 1.61.0) to
  v0.165.0 (core 1.71.0), picking up upstream Go and dependency CVE fixes in the
  collector and OpAMP supervisor binaries. A custom supervisor config that sets
  `reports_remote_config` must drop it — the supervisor has rejected it since
  v0.163.0, and `accepts_remote_config` now covers both.

### ✨ New Features

- **Data source variables on dashboards**: dashboards take a new data source
  variable type that you can use in dashboard filters and tiles, and a tile or
  filter can draw its source from that variable rather than a fixed one — so you
  can repoint a whole dashboard at another source from its filter bar instead of
  keeping a copy per source. Data source variables are supported through the
  external API and MCP as well.
- **Connection variables for raw SQL tiles and SQL query filters**: a connection
  variable supplies the ClickHouse connection a raw SQL tile or SQL query filter
  runs against, and can scope a data source variable to the sources belonging to
  the chosen connection, so one dashboard can be run against a different
  connection without editing every tile. Both kinds of variable accept a source
  or connection name in place of an id, so a value set by hand — in a dashboard
  URL, say — can name what it points at.
- **Filter for or exclude a pattern from Event Patterns**: each row in Event
  Patterns now has "Filter for this pattern" and "Exclude this pattern" buttons
  on hover, and each adds a filter matching every event that fits the pattern in
  the time range, not only the sampled rows, so the results table, histogram and
  counts all update together. Exclusions stack and show as pills next to your
  other filters, survive sidebar filter changes, and are kept in the URL and in
  saved searches; a new include replaces the previous one, and switching source
  removes pattern filters.
- **Ad hoc dashboard filters through the API and MCP**: `/api/v2/dashboards` now
  accepts and returns `ADHOC` filters — with SQL and PromQL source types, and
  their `adhoc` entries in `savedFilterValues` — and
  `clickstack_save_dashboard`, `clickstack_get_dashboard` and
  `clickstack_patch_dashboard` handle the same filters and their saved
  conditions, so an assistant can hand you a dashboard with its ad hoc filters
  already in place. Each filter's sources must exist and be a kind its
  `sourceType` supports. Over MCP, PromQL ad hoc filters are offered only while
  PromQL is enabled and are otherwise hidden and kept as they are on update, and
  a saved condition that names no ad hoc filter, or uses an operator its filter
  can't apply, comes back as a warning.
- **Row key expression on log and trace sources**: set an optional row key
  expression on a source and the side panel's row lookup selects and filters on
  only those columns, instead of detecting keys from table metadata. Leave it
  empty and nothing changes — detection behaves exactly as it does today.
- **Find settings and preferences from the Cmd+K menu**: the command menu now
  lists team settings sections — sources, connections, team members, API keys,
  MCP server, webhooks, query settings and more — and jumps straight to the
  right tab and section. "Preferences" opens the preferences modal, and "Use
  light mode", "Use dark mode" and "Use system color mode" switch the theme on
  the spot.
- **Keep several ClickStack MCP servers side by side**: `hdx mcp install
  --name <server-name>` adds the MCP server under a name you choose, so
  installing a second ClickStack instance no longer overwrites the first. When
  your key belongs to more than one team, the installer asks which teams to add
  a server for and adds one entry per team, and when it finds more than one
  agent it asks which to set up.
- **SQL query dashboard filters**: a dashboard filter can now take its values
  from a ClickHouse SQL query — the filter editor offers a "SQL query values"
  type with a connection, a SQL editor and a preview of the values, and the
  dropdown lists the query's first column in the order it returns, up to 10,000
  values, with the time macros and other filters' variables available inside the
  query. The filter is variable-only, and a template that uses `$__sourceTable`
  or `$__filters`, or whose macros and variable references can't expand, is
  rejected when you save the dashboard — as is a filter pointing at a connection
  that doesn't belong to your team. You can read and write it through the API,
  external API and MCP as well, where MCP also warns about unknown variables and
  source-only macros in the SQL.

### 🔧 Improvements

- **An `IN` operator for ad hoc filters, and a shorter filter input**: ad hoc
  filters take an `IN` operator, and `IN` conditions on the same key are OR'd
  into a single `IN (...)` condition for SQL, or one `=~"a|b"` matcher for
  PromQL, so picking several values for one key reads as one condition rather
  than a stack of them. The filter input collapses to three conditions behind a
  "+N more" toggle, and you are warned when another ad hoc filter already
  applies to the same sources.
- **PromQL sources are named after the connection behind them**: a PromQL
  source's type now reads "Time Series" when it queries a ClickHouse TimeSeries
  table and "Prometheus" when it queries an external Prometheus API, and "Time
  Series / Prometheus" where no connection is known yet — the source form before
  you pick a connection, or a data source variable's kinds. The stored kind is
  still `promql`, and the source that onboarding auto-detection and the local
  dev defaults create is now named "Time Series" rather than "PromQL".
- **Alert checks scale better with the number of alerts**: each alert is now
  evaluated against only its own previous history, so a single check-alerts tick
  no longer re-scans every alert's group history once per alert. Deployments
  with many alerts should see noticeably lighter alert-checking work each tick.
- **Dashboard tile alerts can check every minute**: the 1 minute interval is no
  longer limited to development, so an alert on a dashboard tile can run at the
  shortest interval in your own deployment.
- **`clickstack_save_alert` handles notes and consecutive windows**: the MCP
  tool now accepts `note` and `numConsecutiveWindows`, and an update that leaves
  either field out keeps the stored value instead of clearing it. Send `null`
  when you actually want to clear one.
- **Claude Code and Codex commands are back in the MCP setup panel**: the setup
  panel shows the Claude Code and Codex CLI commands again, alongside the
  `hdx mcp install` command, so connecting one of those agents no longer needs
  another CLI installed first.
- **Bare-text search falls back to a log source's body expression**: when a log
  source has no implicit search column set, bare-text MCP searches, pattern
  filters, event deltas and alert alias queries now search the source's body
  expression instead, so those features have something sensible to match on
  without one configured.
- **One pattern predicate behind the app and MCP**: `templateToRegex`,
  `buildPatternPredicate` and a new, much shorter `buildCompactPatternPredicate`
  now live in `@hyperdx/common-utils/dist/drain`, so the app's new pattern
  filters and the MCP `clickstack_event_patterns` drill-down build their match
  from one implementation — the compact form being short enough to carry in a
  URL. `parsePatternPredicate` reads either form back into its value expression
  and template, and new options match templates mined with extra delimiters or
  by Python Drain3. The MCP drill-down snippet itself is unchanged.

### 🐛 Bug Fixes

- **Numeric range searches work on String attributes**: a range search with
  numeric bounds on a String-typed field, such as
  `LogAttributes.duration_ms:[10 TO 20]`, used to fail outright with "no
  supertype for types String, UInt8". Those bounds now compare with
  `toFloat64OrNull`, and values that aren't numbers simply don't match. `>`,
  `<`, `>=` and `<=` still compare String fields as text, so reach for a range
  such as `:[1000 TO *]` when you want a numeric comparison.
- **Event Deltas no longer leaves a blank panel on an unsupported source**:
  switching from a trace source in Event Deltas mode to a source that doesn't
  support deltas, such as a log source, left the search panel empty. The view
  now falls back to the results table and shows a notification telling you why.
- **Time chart series keep their colour across refreshes**: a series no longer
  changes colour when a chart reloads, because series are now ordered by name
  instead of by the order ClickHouse returned them. A chart you are watching
  stays readable from one refresh to the next.
- **Stacked charts no longer repeat Y-axis labels**: stacked bar and stacked
  line charts showed the same label twice when rounding collapsed two ticks onto
  one value — an axis reading "0, 500, 1k, 2k, 2k" where 1.5k rounded up to 2k.
  The ticks are now distinct.
- **Typing in the source selector replaces the name you picked**: clicking the
  source selector now selects its current label, so what you type replaces the
  old name instead of landing in the middle of it.
- **The team switcher and user preferences are reachable on a phone**: the app
  shell and nav were sized with `100vh`, which on mobile browsers counts the
  area behind the retractable toolbar, so the bottom of the nav sat off screen
  with no way to scroll to it. Both now size to the small viewport, putting
  those items back within reach.
- **The organisation API keys empty state fills its section**: the "No
  organization API keys yet" message now spans the full width of the team
  settings section instead of sitting in a narrow column.

### 📦 Build / Packaging

- **Critical CVEs cleared from the app and collector images**: the collector
  moves to Alpine 3.24 and gomplate v5, and the unused `goose` and `esbuild`
  binaries are gone from the images, so neither image ships those critical CVEs
  any more. See the breaking change above if a custom entrypoint of yours calls
  `goose`.
- **Vulnerable Node dependencies updated in the app image**: the Node packages
  flagged as vulnerable in the app image — axios, the MCP SDK, express, js-yaml,
  brace-expansion and others — have been updated. MCP tool validation errors
  still name the field that failed under the new MCP SDK, and they list the
  accepted values when a tile's `displayType` is wrong.
- **`uuid` updated to 11.1.1 in the API**: the API now depends on `uuid` 11.1.1,
  which carries the fix for GHSA-w5hq-g745-h8pq. No action is needed beyond
  upgrading.

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.45.0 → 2.46.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/api/CHANGELOG.md#2460)
- `@hyperdx/app` 2.45.0 → 2.46.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/app/CHANGELOG.md#2460)
- `@hyperdx/cli` 0.9.0 → 0.9.1 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/cli/CHANGELOG.md#091)
- `@hyperdx/common-utils` 0.35.0 → 0.36.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/common-utils/CHANGELOG.md#0360)
- `@hyperdx/otel-collector` 2.45.0 → 2.46.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/otel-collector/CHANGELOG.md#2460)

<!-- /hyperdx-package-list -->

## v2.45.0 — 2026-11-13

<!-- hyperdx-release-notes version=2.45.0 inputs=8861d0a1698f -->

**PromQL evaluation choice and ClickHouse 26.10**

You can now choose how a PromQL source on ClickHouse is evaluated — through the
Prometheus HTTP API or the `prometheusQuery` table functions — instead of
leaving HyperDX to probe the server on every query. The service map can also now
be split by up to three extra group-by expressions, so a single slow or failing
pod no longer disappears into its service average. This release also moves the
all-in-one image and the Docker Compose files to ClickHouse 26.10.3.7. Two
things change underneath you: TimeSeries tables created from now on default to
schema version 8, which keeps each series' time range in a separate inner table,
and ClickHouse's own `system.metric_log` switches to the bucketed schema. Your
existing TimeSeries tables keep the layout they already have, but metric_log
rows written before the upgrade are left behind in `system.metric_log_0`, so
check anything that reads that table before you upgrade.

### 💥 Breaking Changes

- **`system.metric_log` moves to the bucketed schema**: ClickHouse now writes
  `system.metric_log` in its bucketed form, and the rows recorded before the
  upgrade move to `system.metric_log_0`. A dashboard, alert or saved query
  reading ClickHouse's own metrics from `system.metric_log` will see only
  post-upgrade rows until you point it at both tables.
- **New TimeSeries tables default to schema version 8**: TimeSeries tables
  created after the upgrade keep each series' time range in a separate inner
  table. Existing tables are untouched and keep their current layout, so a table
  created after the upgrade no longer matches the shape of one created before
  it.
- **`clickstack_service_health` no longer returns a verdict**: the MCP tool has
  stopped labelling services critical, degraded or healthy, and no longer tells
  an agent a service needs "no action" — each service keeps its threshold flags,
  score and a factual summary, so agents reason from the numbers rather than a
  verdict that service-wide totals can get wrong. `summary.statusCounts` is
  replaced by `summary.servicesFlagged`, and the span attributes
  `mcp.service_health.critical_count` and `mcp.service_health.degraded_count`
  are replaced by `mcp.service_health.flagged_count`, so update anything that
  reads those fields.

### ✨ New Features

- **Choose how a PromQL source is evaluated**: a PromQL source on ClickHouse can
  now be set to use either the Prometheus HTTP API or the `prometheusQuery`
  table functions, rather than having HyperDX work it out for itself. A source
  pinned to the HTTP API against a server that does not serve it now fails with
  a clear error instead of an obscure one, and onboarding pins a PromQL source
  it detects to the HTTP API when the server serves it.
- **Split the service map by extra dimensions**: you can now add up to three
  extra group-by SQL expressions to the service map — for example
  `ResourceAttributes['k8s.pod.name']` — so a node becomes a service plus those
  values and a slow or failing pod stands on its own instead of being averaged
  into its service.

### 🔧 Improvements

- **PromQL label lookups go through ClickHouse's Prometheus HTTP API**: on
  ClickHouse 26.9+ with the `prometheus_api_v1` handler, label and label-value
  lookups for a ClickHouse-backed PromQL source now proxy to the handler instead
  of querying the TimeSeries tags table with SQL. Older servers, servers without
  the handler, and sources set to `table-function` keep the SQL path, so a
  source that runs queries over HTTP on 26.6-26.8 still gets label
  autocomplete.
- **The MCP `describe_source` tool reads its label catalogue the same way**:
  asked about a ClickHouse-backed PromQL source, `describe_source` now lists
  label and metric names through the `prometheus_api_v1` handler on ClickHouse
  26.9+, so an agent sees the same catalogue the app does. It falls back to SQL
  on older servers, servers without the handler, and sources set to
  `table-function`.
- **Fewer probes for sources without an explicit choice**: a PromQL source that
  does not say how it should be evaluated is still probed, but the answer is now
  kept for 5 minutes instead of being worked out again on every query.

### 🐛 Bug Fixes

- **`{{note}}` is filled in when an alert actually fires**: a webhook body using
  `{{note}}` now carries the alert's note on real alert notifications, not only
  on "Send test", so the context you wrote on the alert reaches the people
  paged by it.
- **MCP webhook and alert tools are declared open-world**: saving a webhook or
  an alert sends HTTP requests to third-party endpoints, so
  `clickstack_save_webhook` and `clickstack_save_alert` now carry
  `openWorldHint: true`. MCP clients that treat open-world tools differently —
  by asking you to confirm before they run, for instance — will now do so for
  these two.

### 📦 Build / Packaging

- **Bundled ClickHouse is now 26.10.3.7**: the all-in-one image and the Docker
  Compose files use `clickhouse/clickhouse-server:26.10.3.7-alpine`.

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.44.0 → 2.45.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/api/CHANGELOG.md#2450)
- `@hyperdx/app` 2.44.0 → 2.45.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/app/CHANGELOG.md#2450)
- `@hyperdx/common-utils` 0.34.0 → 0.35.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/common-utils/CHANGELOG.md#0350)
- `@hyperdx/otel-collector` 2.44.0 → 2.45.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/otel-collector/CHANGELOG.md#2450)

<!-- /hyperdx-package-list -->

## v2.44.0 — 2026-11-11

<!-- hyperdx-release-notes version=2.44.0 inputs=99e8264954db -->

**Time zone picker and optional webhook emoji**

You can now pick a time zone straight from the time picker on the search and
dashboard pages, overriding the one set in your User Preferences, and teams can
create their own API keys — with a description and an expiry — that keep working
after the person who created them leaves. Webhooks now take an optional
`titleEmoji` setting: set it to `false` and notification titles sent through that
webhook arrive without the emoji prefix. Columns added to a ClickHouse table
after HyperDX starts — a new MATERIALIZED column, say — are now visible within
five minutes, with no restart needed. Note before upgrading that the app now
always uses ClickStack branding — brand selection, the HyperDX palette and the
font picker are gone — that HyperDX instruments itself with the ClickStack SDKs
now, which changes the shape of its own telemetry and where that telemetry goes
by default, and that webhooks pointing at private or reserved addresses are now
blocked unless you allowlist their hostnames.

### 💥 Breaking Changes

- **ClickStack branding is now the only theme**: brand selection, the HyperDX
  palette and the font picker have been removed, so the app always uses
  ClickStack branding and its standard font. If you or your team had chosen the
  HyperDX palette or a different font, that choice no longer applies. Light,
  dark and system colour mode stay in Preferences.
- **Webhooks to private or reserved addresses are blocked**: generic and
  incident.io webhooks whose hostname resolves to a private or reserved address
  are now rejected, and the check runs on the address actually dialled, so it
  also covers DNS rebinding. If your self-hosted setup notifies an internal
  hostname, add it to `WEBHOOK_HOSTNAME_ALLOWLIST` before upgrading or those
  notifications will stop going out.
- **HyperDX self-instruments with the ClickStack SDKs**: HyperDX's own telemetry
  now comes from `@clickhouse/clickstack-node` and
  `@clickhouse/clickstack-browser` in place of `@hyperdx/node-opentelemetry` and
  `@hyperdx/browser`, and it changes shape. HTTP spans carry the stable semantic
  convention keys (`http.request.method`, `http.response.status_code`,
  `url.full`), pino records arrive under the
  `@opentelemetry/instrumentation-pino` scope with real severity numbers instead
  of the `node-logger` scope at severity number 0, console capture covers every
  `console` call in the API, browser console output is recorded as log records
  rather than spans, uncaught exceptions are recorded as FATAL log records, and
  an API error is an exception event on the Express span instead of a separate
  error span. Browser telemetry names the user as `user.id`, `user.email` and
  `user.name` instead of `userEmail` and `userName`, keeps the team name as
  `teamName`, no longer records a `user navigated` action, and no longer records
  request and response headers or bodies on fetch and XHR spans; browser
  sessions restart once after the upgrade. Update anything — a saved search,
  alert or dashboard — keyed on the old attribute names before you upgrade.
- **Self-telemetry is configured with the OpenTelemetry variables**:
  `HYPERDX_API_KEY` still enables self-instrumentation, but without
  `OTEL_EXPORTER_OTLP_ENDPOINT` server-side self-telemetry now goes to
  `http://localhost:4318` instead of `https://in-otel.hyperdx.io`, so set the
  endpoint explicitly. `HDX_NODE_*` variables are no longer read; capture
  request headers and bodies with `OTEL_INSTRUMENTATION_HTTP_CAPTURE_HEADERS_*`
  and `CLICKSTACK_CAPTURE_HTTP_BODY` instead. Browser traces and logs are now
  sent gzip-compressed every 5 seconds, so if the browser sends to a collector
  other than ClickStack's, that collector's CORS `allowed_headers` must be `"*"`
  or include `content-type` and `content-encoding` (and `authorization`), and a
  proxy in front of it must forward `Content-Encoding` unchanged. The per-signal
  browser endpoints and `NEXT_PUBLIC_OTEL_RESOURCE_ATTRIBUTES` work as before.
- **The Next.js server reports telemetry from production builds too**: with
  `HYPERDX_API_KEY` or `OTEL_EXPORTER_OTLP_HEADERS` set, the Next.js server now
  sends its own telemetry in production builds, not only under `next dev`. It
  reports under its own service name — the configured one plus `-next`
  (`hdx-oss-app-next` in the docker-compose `app` service and when no name is
  set) — so its spans stay apart from the API's and the browser's, and the
  HyperDX images now default `OTEL_SERVICE_NAME` to `hdx-oss-app`. Each `/api`
  request gains Next.js server spans for the proxy hop, while requests for build
  and `public/` assets such as `/_next/static/*`, `/__ENV.js` and `/pyodide/*`
  are not traced. `HDX_EXPORTER_ENABLED=false` turns it off along with browser
  telemetry.

### ✨ New Features

- **Pick a time zone from the time picker**: the search and dashboard pages let
  you choose the time zone they display, overriding the zone set in User
  Preferences. The picker shows the zone it is using, and your choice is kept in
  the URL and carried through links from charts and tables, so a shared link
  opens in the same zone you were reading.
- **Emoji prefix in webhook titles is now optional**: webhooks take a new
  `titleEmoji` option, and setting it to `false` sends notification titles
  through that webhook without the leading emoji — useful where the receiving
  system renders it poorly or your team would rather read a plain title.
- **Team-owned API keys**: team members can now create API keys that belong to
  the team rather than to the person who made them, each with a description and
  an expiry. A key keeps working after its creator leaves, so an integration no
  longer stops the day someone moves on.
- **Ad hoc dashboard filters can narrow their own suggestions**: an ad hoc
  filter on a SQL source can now carry a SQL or Lucene "Keys and values filter",
  much like a queried filter's dropdown values filter, limiting the rows its
  keys and values are suggested from, and it can reference the dashboard's other
  variables. While it points at a required filter with nothing selected, the ad
  hoc filter won't add or edit conditions and names the filter it is waiting on,
  and a suggestion lookup that fails now shows the database's error message.
- **Browser events on the trace waterfall and in the row side panel**: the
  waterfall now plots the request timings an OpenTelemetry browser SDK records
  as dots along fetch and XHR spans, and shows the click that triggered a
  browser trace, so you can see where time went in the browser without leaving
  the trace. The row side panel summarises the clicks, navigations and console
  messages those SDKs record, and navigation rows no longer show an HTTP Request
  section that never applied to them.
- **JavaScript stack traces broken into frames**: the Exception panel now parses
  the JavaScript stack traces that OpenTelemetry SDKs report into individual
  frames, with its own section for each `Caused by:` error, so you can follow an
  exception and the errors behind it instead of reading one block of text.
- **Session IDs from older browser SDKs land on `session.id`**: spans, logs and
  session replay events from older `@hyperdx/browser` SDKs carry the session id
  only in the `rum.sessionId` resource attribute, and the collector now gives
  them the OpenTelemetry `session.id` attribute as well, so anything keyed off
  the standard attribute sees them too. An existing `session.id` is never
  overwritten and `rum.sessionId` is kept; if you override pipeline
  `processors:` lists in `CUSTOM_OTELCOL_CONFIG_FILE`, add `transform/session_id`
  to keep this. Newly created `hyperdx_sessions` and `otel_logs` tables also get
  `MATERIALIZED` session id columns with skip indexes, so session queries no
  longer read the attribute maps — existing tables need an
  `ALTER TABLE ... ADD COLUMN` to benefit.
- **Filter the v2 list alerts endpoint**: the v2 API for listing alerts now
  accepts tag, search, source and state filters, so you can ask for just the
  alerts you care about rather than fetching them all and filtering yourself.
- **Connect an AI agent without pasting a key**: the new
  `npx @hyperdx/cli mcp install` asks for a personal access key or an
  organisation API key with hidden input, checks it, and adds the ClickStack MCP
  server to Claude Code, Codex, Cursor and VS Code. Team Settings now leads with
  this command, so a key no longer has to go into a copied command or an agent
  chat; the per-agent snippets are still there for setting up one agent by hand.
- **Describe any table over MCP**: the new `clickstack_describe_table` tool
  lists the tables in a database and describes one that is not a registered
  source — its columns, keys, engine, skipping indices, approximate size and an
  optional row sample — so an assistant can look into data you have not set up
  as a source yet.
- **Set a dashboard's saved filter values over MCP**: the MCP dashboard tools
  can now set a dashboard's `savedFilterValues`, so an assistant building or
  updating a dashboard can leave its filters pre-filled rather than having you
  set them by hand afterwards.
- **Run up to ten MCP SQL queries in parallel**: `clickstack_sql` now accepts a
  `queries` array and runs up to ten independent queries at once under a shared
  60 second deadline, with each query reporting its own `ok`, `error` or
  `timeout` status so one failure does not take the others down with it.
  Single-query calls using `sql` behave exactly as before.
- **Narrower MCP table queries**: `clickstack_table` now takes an optional
  `limit` and `having`, so an assistant can cut a grouped result down to the
  rows worth reading rather than filtering them afterwards. Grouped results with
  no `orderBy` now come back ordered by the first select item, descending, which
  puts the largest values first instead of leaving the order to ClickHouse.

### 🧪 Experimental

PromQL support is gated behind the `ENABLE_PROMQL` flag; these changes apply
once it is on.

- **PromQL sources and tiles over MCP**: `clickstack_describe_source` now
  returns a PromQL source's label names and metric names — from a ClickHouse
  TimeSeries table or a Prometheus-compatible endpoint — instead of a column
  schema, and both it and `clickstack_list_sources` say which backend the source
  uses, explaining how to read a TimeSeries table with `clickstack_sql`.
  Prometheus endpoint sources no longer show a placeholder table, and the MCP
  dashboard tools read and write PromQL tiles and `PROMETHEUS_LABEL` filters.
  With `ENABLE_PROMQL` off, MCP hides PromQL sources from listing, describing
  and deleting, `clickstack_save_source` no longer accepts `kind: "promql"`, and
  the dashboard tools hide PromQL tiles rather than discarding them, so a
  dashboard edited through MCP keeps its PromQL tiles intact.
- **Run a PromQL query over MCP**: the new `clickstack_promql` tool runs PromQL
  against a PromQL source, and the MCP prompts and instructions now cover
  PromQL sources, tiles and label filters while PromQL is enabled, so an
  assistant knows how to reach them. Label lookups and queries also refuse a
  Prometheus endpoint response over 8 MB rather than buffering the whole thing
  into memory.
- **Query a PromQL tile over MCP**: the `query_tile` and `query_tiles` tools now
  run PromQL tiles as well, against both Prometheus-compatible endpoints and
  ClickHouse TimeSeries tables, so an assistant can read the numbers behind a
  PromQL tile rather than only its definition. PromQL table and histogram
  heatmap tiles come back in the rows the dashboard itself draws, so what the
  assistant reads matches what you see on the dashboard.

### 🔧 Improvements

- **The ClickStack hexagon and bolt mark across the app**: the logo, the
  collapsed nav and the favicon now carry the ClickStack hexagon and bolt mark,
  so the browser tab and the sidebar match the branding the rest of the app
  uses. The expanded sidebar spells out the ClickStack name as text beside the
  symbol, and a new favicon set, an SVG included, covers the browser tab,
  bookmarks and touch icon.
- **A tighter trace side panel**: the trace waterfall starts higher up the
  panel, because a span no longer repeats its name in a box under the panel
  title or shows its service as a chip beside the metadata row that already
  names it, and the "⌘/Ctrl + scroll to zoom" hint has moved into the timeline's
  top-left corner instead of claiming a row of its own. Span names too long for
  the title keep their box, and log panels are unchanged.
- **Opening a row queries it once**: the side panel ran the same `SELECT *` row
  query twice, once for the panel and again when its Overview or Column Values
  tab mounted. A row that was found is now reused from the cache, so that tab
  and later tab switches do not query it again; a different row or source still
  runs the query, and a row that was not found is looked up again.
- **One name when you alert on a search**: creating an alert from the search
  page now asks for a single name rather than two. An unsaved search is named
  once in the alert modal's header and the alert inherits that name and its
  tags; on a saved search the alert's own field is labelled "Alert name" and
  shows the inherited name as its placeholder instead of pre-filling a
  duplicate.
- **Collapsed pinned filters stay collapsed**: a pinned filter you collapse in
  the search sidebar stays collapsed the next time that source loads, instead of
  opening again every time.
- **Better compression for newly created tables**: the collector's seed schemas
  now pin `ZSTD(3)` rather than `ZSTD(1)`, which compresses your data further
  for a small insert-time CPU cost and no change to read performance. Only
  tables created from here on are affected; existing tables keep the codecs they
  already have.
- **Logs with a severity number but no severity text get a level**: logs that
  arrive with a severity number and an empty severity text, such as those from
  the new browser SDK, now get the matching level text (`info`, `error`, and so
  on), so they read and filter like every other log. Severity text set by the
  producer is never overwritten.
- **Browsers cache the collector's CORS preflights for 10 minutes**: the OTLP
  receiver now answers preflight requests with `Access-Control-Max-Age: 600`.
  Browsers previously cached a preflight for only 5 seconds, which is exactly
  how often the browser SDK exports, so about half of its requests to the
  collector were preflights.
- **Persisted `_block_number` and `_block_offset` columns detected more
  reliably**: when a table's `CREATE` query omits them, HyperDX now falls back to
  the server's MergeTree settings to work out whether they are persisted —
  reading `system.shared_merge_tree_settings` first on ClickHouse Cloud, then
  `system.merge_tree_settings` per key — so the features that rely on those
  columns keep working on tables where the setting is applied server-side rather
  than spelled out in the schema.
- **Sharper query guidance for MCP agents**: the MCP tool descriptions and the
  query guide now recommend the quoted Lucene form `field:"value"` for exact
  matches, and bare terms or phrases for log body text, so the queries an
  assistant writes still make use of the primary key and the text index.
- **`minAutoGranularity` documented in the external API**: `GET`, `POST` and
  `PUT /api/v2/sources` already accepted and returned `minAutoGranularity` on
  metric and PromQL sources, but the OpenAPI spec left it out, so clients
  generated from the spec dropped or rejected the field. The spec now documents
  it, and generated clients can set and read it like any other source setting.

### 🐛 Bug Fixes

- **Metric points with no recorded value stay out of charts and alerts**: when a
  scraped series goes away or a scrape fails, the collector's `prometheus`
  receiver sends a point flagged "no recorded value" — a Prometheus staleness
  marker — and the ClickHouse exporter stores it as zeros. Charts and alerts
  read that as a real measurement, so a gauge's `min` and `avg` dropped and its
  `count` still included the series that had gone, and a counter or histogram
  that came back after the marker counted its whole total over again. Metric
  queries now skip points carrying the flag.
- **Cached table columns refresh after 5 minutes**: the metadata cache kept each
  table's `DESCRIBE` result for the life of the process, so columns added with
  `ALTER TABLE`, such as new MATERIALIZED columns, were not picked up until the
  API restarted. Cached columns now expire after 5 minutes; other cached
  metadata is unchanged.
- **Alerts can no longer be set on tiles that never fire**: dashboard tiles the
  alert checker does not evaluate — PromQL tiles, and builder tiles with an
  unsupported display type — now reject alerts outright, instead of accepting
  one that stayed silent forever. Any such alert already saved is dropped the
  next time its dashboard is saved, so move it to a tile the checker supports if
  you were relying on it.
- **Resolved grouped alerts name the group that resolved**: when a group
  vanishes from the data, the alert resolves with that group's values filled in
  for `{{attributes.*}}` in the title and message, and `{{var.*}}` in the webhook
  body, so you can tell from the notification which group went quiet.
- **Row detail lookups work on FIPS ClickHouse and with special characters in
  JSON keys**: looking up a JSON row no longer relies on MD5, which FIPS-enabled
  deployments refuse to run — the lookup uses SHA256 instead — and path segments
  containing special characters, a key prefixed with `@`, say, now stay quoted.
  Row details and drill-down return the row rather than failing or reading the
  key as something else.
- **Row details no longer open the wrong row on tables with a single block
  column**: the key-only lookup is used only where a table persists both
  `_block_number` and `_block_offset`. One block column on its own — from a
  server-wide `enable_block_offset_column`, say — is not unique against a
  second-precision primary key and could open a different row, so it is now
  added only as a tiebreaker to the full-row lookup.
- **"Denoise results" removes noise on ordinary data again**: a pattern now
  counts as noisy above 5% of the sampled events rather than 10%, a bar that
  often matched nothing at all, so denoising a typical result set actually hides
  the repetitive lines it was meant to — and patterns containing error or
  warning lines are never hidden. Denoise also mines the source's body column
  instead of whatever the last column in the table happened to be, strips
  ANSI-coloured rows matching a noisy pattern, tells you when results can't be
  denoised, and lists what it hid as a short, expandable summary. The MCP
  `denoise` option uses the same 5% threshold.
- **Charts show a spinner while they load**: a chart tile now shows a spinner
  and "Loading Chart Data..." while its query is in flight, including when the
  previous result was empty — before, it kept reading "No data found within time
  range." until the new query finished, which looked like an answer rather than
  a wait. Loaders are a neutral grey now instead of yellow.
- **Row details show a loader while they load**: expanded search rows and the
  trace viewer's span details read "Empty" or "No body for this event." while
  the row was still on its way, which looked like a row with nothing in it. Both
  now show a loader until the row arrives.
- **Session replays from separate page loads no longer collide**: browser SDKs
  up to `@clickhouse/clickstack-browser` 1.2.0 number replay events from 1 again
  on every page load, so when a page closed before all the chunks of a large
  event were sent, its leftover chunk could be joined onto a later page's event
  of the same number — that snapshot then failed to parse and never rendered.
  Chunks are now grouped by event number and full-precision timestamp, and
  replay rows are ordered by that timestamp, so rows from two page loads in the
  same second no longer interleave. The app's own browser telemetry moves to
  `@clickhouse/clickstack-browser` 1.2.1, whose replay event numbers no longer
  repeat across page loads.
- **Legacy `STATUS_CODE_ERROR` spans count as errors on the service map and
  trace waterfall**: spans from collectors that emit the long status form were
  not recognised as errored in either view, so both undercounted errors. That
  value is now counted alongside the short `Error` form.
- **Prometheus connections with credentials in the host work again**: a host
  such as `http://user:pass@prometheus:9090` failed every PromQL query with
  "Failed to reach Prometheus", because `fetch` rejects URLs carrying
  credentials. Those credentials are now sent as a Basic auth header instead.
- **PromQL label lookups work on ClickHouse 26.10's TimeSeries tables**: schema
  version 8, the default from ClickHouse 26.10, keeps each series' time range in
  a separate time ranges table rather than in the tags table's
  `min_time`/`max_time`, so dashboard variables and label autocomplete failed
  with "requires store_min_time_and_max_time = 1" and time-bounded lookups read
  the whole tags table. Those lookups now read the time ranges table, so they
  resolve on version 8 tables and stay bounded by the window you asked for, and
  a lookup with `match[]` reads only the matched metrics' tags rows when every
  selector names its metric, rather than every metric's.
- **Saving a search no longer reloads the page**: the newly saved search opens
  with a client-side navigation instead of a full page load, which also fixes
  the 404 this caused on the static ClickStack build.
- **Heatmap tooltips no longer shift the tile**: hovering a heatmap added
  scrollbars and nudged the tile, because the tooltip was drawn inside the
  chart. It now sits above the chart, so the tile stays put as you read across
  it.
- **The sidebar toggle works on narrow screens**: on compact viewports the
  toggle did nothing at all. It now opens the full nav as an overlay over the
  page, so you can reach every section without widening the window.
- **The app loads in browsers reporting a POSIX-style language**: a browser
  whose language reads as something like `en-US@posix` crashed the app on load.
  Those locales are handled now, so the app starts as it should.
- **Dashboards and saved searches keep their team and owner**: a PATCH request
  that included `team` or `createdBy` could move a dashboard or saved search to
  another team, or rewrite who owned it. Both fields are now ignored on update,
  so neither can be changed that way.
- **Usage stats run against password-protected ClickHouse connections**: the
  usage stats job failed ClickHouse authentication whenever the connection
  required a password. It now authenticates correctly, so those deployments
  report usage stats again.
- **Event pattern drill-downs return the events they describe**: each pattern
  from `clickstack_event_patterns` now carries a SQL `whereSnippet` that keeps
  the template's token order and variable positions and includes both the
  caller's filter and the source table filter, so handing it to
  `clickstack_search` returns that pattern's events. Previously a template like
  `Sending <*> rows` produced `Body:"Sending rows"`, which matched nothing, and
  map fields produced Lucene that would not parse. Patterns can also be mined
  from a key inside a JSON body, and the tool now reports its sample coverage
  and the trend bucket interval and boundaries it actually used.
  `clickstack_event_patterns`, `clickstack_emerging_signals` and dashboard
  event-pattern tiles also apply the log source's `tableFilterExpression` now,
  so their counts can drop for sources that set one, and each cluster is
  reported with its own template rather than occasionally that of a different
  cluster of the same length.
- **Oversized MCP responses keep more of what you asked for**: a response over
  the size budget now shortens a long string with a `…(+N chars)` suffix instead
  of replacing it outright, and records what it cut in `trimNotes`.
  `clickstack_event_patterns` and `clickstack_emerging_signals` drop samples and
  shorten long patterns before they discard whole patterns, so the `topN` you
  asked for survives wherever it can.

### 📦 Build / Packaging

- **systeminformation updated past its command injection advisories**: the API
  pulls systeminformation in through
  `@opentelemetry/instrumentation-host-metrics`, but the root `resolutions` pin
  held the lockfile at 5.30.7, which carries known command injection advisories
  — among them two high-severity ones in `networkInterfaces()` on Linux
  (GHSA-5xpp-75jx-m839, GHSA-hvx9-hwr7-wjj9). The pin now starts at 5.33.19, the
  newest 5.x release, which fixes all of them.
- **The app image is now published as `clickhouse/clickstack` as well**: the
  HyperDX image goes out under `clickhouse/clickstack` alongside the existing
  `hyperdx/hyperdx`, matching the other `clickhouse/clickstack-*` images, so you
  can pull it under either name. Release workflows no longer log in to ghcr.io,
  which was receiving no pushes.
- **Project links and the bundled compose file point at ClickStack**: the GitHub
  links the app and packages carry — changelog, support and package metadata —
  now point at `ClickHouse/ClickStack`, and `docker-compose.yml` pulls the app
  image as `clickhouse/clickstack`.
- **App builds no longer fail on extensionless Google Fonts URLs**: the app
  moves to Next.js 16.4.3, fixing the intermittent build failures that happened
  when Google Fonts returned a font URL without a file extension. Only builds of
  the app from source are affected.

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.43.1 → 2.44.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/api/CHANGELOG.md#2440)
- `@hyperdx/app` 2.43.1 → 2.44.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/app/CHANGELOG.md#2440)
- `@hyperdx/cli` 0.8.0 → 0.9.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/cli/CHANGELOG.md#090)
- `@hyperdx/common-utils` 0.33.0 → 0.34.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/common-utils/CHANGELOG.md#0340)
- `@hyperdx/otel-collector` 2.43.1 → 2.44.0 — [changelog](https://github.com/ClickHouse/ClickStack/blob/main/packages/otel-collector/CHANGELOG.md#2440)

<!-- /hyperdx-package-list -->

## v2.43.1 — 2026-10-31

<!-- hyperdx-release-notes version=2.43.1 inputs=b9b44254f52c -->

**Multipath TCP disabled in the collector image**

The collector image now sets `GODEBUG=multipathtcp=0` at startup, so it no longer
opens Multipath TCP listeners — Go 1.24 and later turn them on by default — which
mitigates CVE-2026-98432 with no change needed on your side. The all-in-one image
picks up the same setting. Any other `GODEBUG` values you pass through are kept,
and an explicit `multipathtcp=` of your own is left exactly as you set it, so you
can still opt back in to MPTCP. Patching the host kernel remains the actual fix.

### 📦 Build / Packaging

- **Multipath TCP listeners no longer opened by the collector**: the collector
  image, and the all-in-one image with it, starts with
  `GODEBUG=multipathtcp=0`, mitigating CVE-2026-98432 on hosts where Go 1.24+
  would otherwise listen over MPTCP. Your own `GODEBUG` settings are preserved
  and an explicit `multipathtcp=` value is honoured as written; patching the host
  kernel is still the real fix.

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.43.0 → 2.43.1 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2431)
- `@hyperdx/app` 2.43.0 → 2.43.1 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2431)
- `@hyperdx/otel-collector` 2.43.0 → 2.43.1 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2431)

<!-- /hyperdx-package-list -->

## v2.43.0 — 2026-10-30

<!-- hyperdx-release-notes version=2.43.0 inputs=c36a45573378 -->

**Alert tags in webhooks and OTel session replay**

Alerts now carry their tags into webhook notifications: Generic and incident.io
webhook bodies can read `{{tags}}` as a comma-separated list or iterate them
with `{{#each tags}}`, so one shared webhook can route alerts to the team that
owns them. Session replay also reaches beyond the HyperDX browser SDK — sessions
recorded by an OpenTelemetry browser SDK that sends `session.id` are now listed
and play back alongside the rest, with the clicks, navigations, console output
and exceptions those SDKs record shown next to the replay. Filters on map
columns such as `LogAttributes` now match values containing quotes or
backslashes, instead of quietly coming back with no rows at all. The alert
preview chart also shades the correct side of the threshold line again for
"above" and "not between" alerts, so the highlighted region matches the
condition the alert actually fires on.

### ✨ New Features

- **Alert tags in webhook bodies**: Generic and incident.io webhook templates can
  now read an alert's tags as `{{tags}}` for a comma-separated list, or iterate
  them with `{{#each tags}}`, and the default incident.io body includes them in
  `metadata.tags`. One shared webhook can now route alerts by their owning team
  rather than needing a webhook per team.
- **Session replay from OpenTelemetry browser SDKs**: sessions recorded by an
  OpenTelemetry browser SDK that sends `session.id` now appear in the session
  list and play back in session replay, so replays from those SDKs are no longer
  missing.
- **Browser events alongside those replays**: clicks, navigations, console
  output and exceptions captured by an OpenTelemetry browser SDK now show up in
  the replay's event list, so you can follow what the user did and what the page
  logged without leaving the player.

### 🔧 Improvements

- **Sentence case across the sidebar and menus**: navigation labels, menu items
  and tooltips now read in sentence case rather than a mix of styles, so the
  interface is consistent wherever you look.

### 🐛 Bug Fixes

- **Map filters match values containing quotes or backslashes**: a filter like
  `LogAttributes['key'] = 'value'` returned no rows when the value contained a
  quote or a backslash. Those values are now compared exactly as you wrote them.
- **The alert preview shades the right side of the threshold**: "above" and "not
  between" alerts highlighted the region below the threshold line in the preview
  chart. The shaded region now shows the range that will trigger the alert.
- **Column names containing a comma survive editing**: a backtick-quoted column
  name with a comma in it was split in two when you toggled a column in the
  search results or edited a chart's group by. Such names are now kept intact.

### 📦 Build / Packaging

- **Bundled ClickHouse pinned to 26.8.36.3**: the all-in-one image and the Docker
  Compose files now use `clickhouse/clickhouse-server:26.8.36.3-alpine` in place
  of the floating `26.8-alpine` tag, so a deployment picks up the ClickHouse
  security fix and stays on a known version.

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.42.0 → 2.43.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2430)
- `@hyperdx/app` 2.42.0 → 2.43.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2430)
- `@hyperdx/common-utils` 0.32.0 → 0.33.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/common-utils/CHANGELOG.md#0330)
- `@hyperdx/otel-collector` 2.42.0 → 2.43.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2430)

<!-- /hyperdx-package-list -->

## v2.42.0 — 2026-10-23

<!-- hyperdx-release-notes version=2.42.0 inputs=dd8269fc0d9b -->

**Ad hoc dashboard filters and docked alert editing**

Dashboards gain ad hoc filters: add filters to a dashboard on the fly, have the
conditions broadcast to every tile, and click a cell in a search or table tile
to filter by that value without opening an editor. Chart alerts now open in a
side panel docked beside the chart editor, so the preview chart stays in view
while you tune the alert, and a new Content font size preference scales the
search results table, data tables and chart labels when the default is too small
to read comfortably. User Preferences also replaces the "Use UTC time" switch
with a picker for any time zone, so timestamps read in the zone you actually work
in. PromQL also moves onto sources — the `/api/v1/prometheus/*` routes now take a
`sourceId`, and provisioned dashboards with PromQL tiles must set `source` before
you upgrade.

### 💥 Breaking Changes

- **PromQL queries resolve through their source**: the `/api/v1/prometheus/*`
  routes now take `sourceId` in place of `connectionId` and read the connection
  and TimeSeries table from that PromQL source, so caller-supplied
  `database`/`table` params are ignored for ClickHouse and are no longer
  forwarded to external Prometheus endpoints. Saved PromQL chart configs now
  require `source` and no longer persist `connection`, so update any provisioned
  dashboard carrying PromQL tiles before upgrading (#3372, thanks @karl-power!).
- **ClickHouse is scraped in its own `clickhouse` job**:
  `CLICKHOUSE_PROMETHEUS_METRICS_ENDPOINT` now accepts an `http://` or
  `https://` URL as well as a bare `host:port`, and with `https://` both the
  collector's `prometheusremotewrite` exporter and the OpAMP-managed scrape use
  TLS and verify the server certificate against the system CAs — previously an
  HTTPS-only endpoint could not receive metrics at all. Scraped ClickHouse
  metrics now carry `job="clickhouse"` rather than `job="otelcol"`, so repoint
  anything keyed on the old label, and note the collector now exits at startup
  with a clear error if the endpoint includes a path or a scheme other than
  `http` or `https`; a bare `host:port` keeps plain HTTP and is unchanged
  (#3330, thanks @karl-power!).

### ✨ New Features

- **Ad hoc filters on any dashboard**: a dashboard can now carry filters you
  configure once and fill in from the filter bar, with the conditions broadcast
  to every tile rather than edited tile by tile. Clicking a cell in a search tile,
  a group-by cell in a table tile, or a series on a time chart turns that value
  into an ad hoc filter, and importing a dashboard remaps its ad hoc filters onto
  your own sources (#3380, #3405, thanks @pulpdrew!).
- **Edit chart alerts in a docked side panel**: "Add alert" / "Edit alert" opens
  a panel beside the chart editor that fills its visible height and resizes from
  the left edge, so the preview chart stays in view while the alert is tuned.
  Keep a new alert with "Add alert" or an existing one with "Update alert" —
  closing the panel discards the changes — while the chart's own Save and Cancel
  move up to the chart name row (#3222, thanks @teeohhem!).
- **A content font size preference**: the small text in the log and trace tables
  could only be adjusted with browser zoom, which shrinks the surrounding chrome
  too. User preferences now carry a **Content font size** (small / medium /
  large) that scales the search results table, data tables, expanded row JSON,
  and chart axes, legends and tooltips; small is the default and matches the
  previous sizes, so nothing changes until you opt in (#3166, thanks
  @MikeShi42!).
- **Pick any time zone, not just UTC**: User Preferences now offers a time zone
  picker in place of the "Use UTC time" switch, with Local and UTC pinned at the
  top of the list, so timestamps can be read in whichever zone you work in. The
  display setting is stored as a time zone now, and an existing UTC preference is
  converted for you (#3447, #3449, thanks @karl-power!).
- **Heatmaps from PromQL metrics**: a PromQL query can now drive a distribution
  heatmap calculated from its values, and a histogram heatmap built from bucket
  metrics (#3326, #3332, thanks @pulpdrew!).
- **Choose how a line is drawn between points**: time series tiles gain a line
  interpolation display setting — smooth, linear or step — so a chart can be
  drawn to suit the data behind it (#3393, thanks @pulpdrew!).
- **Group by on the search page histogram**: the histogram above your search
  results can now be broken out by a field, so you can see which service, status
  or host a spike came from without leaving the search page (#3407, thanks
  @pulpdrew!).
- **Tile descriptions**: the tile editor gains a description field, stored on the
  tile's chart config next to its name and shown as an info tooltip beside the
  tile name. Series tile descriptions are accepted and kept by the external
  Dashboards API too (#3352, #3403, thanks @felipe-carvalho12 and @karl-power!).
- **Author dashboards and saved searches from the CLI**: `hdx dashboards` gains
  `export --id <id-or-name>` for a round-trip JSON definition, `create` from
  either a full `--file` definition or inline `--chart` / `--chart-file`
  arguments laid out on a grid automatically, and `import --file <json>` with
  `--if-not-exists` and `--name-override`. The default `list` subcommand picks up
  `--query` name filtering and `--format table|json|csv`, and a new
  `hdx saved-searches` group can list and create saved searches
  (`--name/--source/--where/--where-language/--select/--order-by/--tags`).
  Definitions are validated locally against the shared schema before they are
  sent, missing tile ids are generated for you, and listing saved searches now
  calls the right API path instead of always returning 404 (#2914).
- **PromQL tiles in the external Dashboards API**: `/api/v2/dashboards` now
  returns PromQL tiles and accepts them on create and update, as
  `configType: "promql"` with a `sourceId` and a list of `expressions`. They were
  previously left out of responses, so saving a dashboard back through the API
  deleted them. A tile whose `sourceId` is not a PromQL source is now rejected
  with a 400, and MCP dashboard tools still hide PromQL tiles until they can edit
  them — but a `clickstack_save_dashboard` update no longer deletes the tiles it
  hides. Creating or updating a PromQL source through `POST` or
  `PUT /api/v2/sources` is likewise rejected with a 400 unless `ENABLE_PROMQL` is
  set, since such a source cannot be queried without it (#3379, #3414, #3416,
  thanks @karl-power!).
- **Group-by values in webhook body templates**: a webhook body template can now
  read the alert's group-by values as `{{var.<column>}}`, so a notification can
  name the service or host it fired for, and those values are kept on resolve
  notifications as well (#3384, thanks @jordan-simonovski!).
- **`clickstack_sql` can target a source**: the MCP SQL tool now accepts an
  optional `sourceId`, so `$__sourceTable` expands to that source's table.
  Unknown sources, other teams' sources, and a source on a different connection
  than `connectionId` are rejected, as is `$__sourceTable` with no `sourceId`
  (#3355, thanks @squaredg!).
- **A per-service health report in one MCP call**: the new
  `clickstack_service_health` tool reports throughput, error rate and p50/p95/p99
  latency for each service in a trace source, along with its top error groups,
  compared with yesterday and ranked worst first — so an assistant can size up a
  fleet without stitching several queries together (#3411).
- **The service map remembers your sampling rate**: the sampling rate you pick on
  the service map is kept in local storage so it survives a reload; a
  `samplingFactor` URL param still takes precedence (#3388, thanks @pulpdrew!).
- **SeverityNumber and EventName expressions on log sources**: a log source can
  now carry an optional `severityNumberExpression` pointing at the numeric
  OpenTelemetry SeverityNumber (1-24), and an optional `eventNameExpression`
  pointing at the OpenTelemetry log EventName. Source auto-detection sets each
  when an OTel log table has an integer `SeverityNumber` or a string `EventName`
  column. Both fields are stored and editable only for now — log levels still
  come from the severity text, and nothing reads EventName yet (#3425, #3436,
  thanks @SpencerTorres!).

### 🔧 Improvements

- **The span panel reads current OpenTelemetry HTTP and RPC conventions**: the
  span side panel and trace waterfall now read the current OTel HTTP and RPC
  semantic conventions, with the deprecated names kept as fallbacks. The HTTP
  panel is redesigned around a request line and its details, gRPC and other RPC
  calls get a panel of their own, and correlated log errors and warnings are
  flagged by `SeverityNumber` or case-insensitive `SeverityText` (#3410, thanks
  @SpencerTorres!).
- **Exceptions show wherever they were recorded**: the Exception panel now opens
  for logs and spans carrying `exception.type`, `exception.message` or
  `exception.stacktrace` attributes, not only for `exception` span events. The
  trace waterfall shows correlated logs even when their span was never exported
  and colours error logs and `exception` span events red there, and the default
  trace sources now set `spanEventsValueExpression` and
  `spanLinksValueExpression` so span exceptions and links load out of the box.
  The default sources also gain the summary and exponential histogram metric
  tables and drop the key rollup tables the schema no longer creates (#3412,
  thanks @SpencerTorres!).
- **Finding keys inside Map and JSON filter groups**: groups such as
  `LogAttributes` and `ResourceAttributes` in the search filter sidebar now have
  a key search matching the value search on regular filters, sort their keys
  alphabetically after keys with a selected value and pinned keys, and stay
  expanded or collapsed when you scroll them out of view and back. The Filter
  Keys Fetch Limit (default 100) also applies to each Map column now, so
  `LogAttributes` keys no longer crowd out every other Map column (#3368, #3377,
  #3392, #3397, thanks @knudtty!).
- **Filter values appear as they arrive**: filter values stream into the UI as
  each query finishes instead of the sidebar waiting for all of them, and a
  cancelled stream's partial results are kept out of the cache so the next open
  doesn't show a half-filled list (#3348, #3406, thanks @knudtty!).
- **Faster sessions and Database drawer queries**: the sessions query scopes its
  trace scan to RUM services, and the Services > Database query drawer uses the
  span attribute skip index instead of scanning the whole trace window (#3351,
  #3358, thanks @archat-hash and @vinzee!).
- **Row details open without the slow full-row lookup**: row details now resolve
  with the primary key plus whichever of `_block_number` / `_block_offset` the
  table persists, rather than falling back to a full-row lookup when only one of
  `enable_block_number_column` / `enable_block_offset_column` is set (#3364,
  thanks @knudtty!).
- **Webhook body templates are checked before an alert fails**: the webhook form
  compiles the body template as you edit it and shows the Handlebars error with
  its line and column, and the API now rejects a generic or incident.io template
  that doesn't compile — or that calls a helper delivery doesn't register, such
  as a typo for `eq` — with a 400 on create, update and test. A new
  `POST /api/v2/webhooks/validate` checks a webhook config without saving it, at
  Terraform plan time for instance (#3350, #3365).
- **The dashboard tile menu stays on screen**: a dashboard with many groups no
  longer pushes the tile menu off screen — the group list moved into a scrollable
  "Move to group" submenu (#3360, thanks @jordan-simonovski!).
- **Saved search is usable on a phone**: below 900px the filters open in a
  drawer and SELECT and ORDER BY stay behind "Columns", so the log table keeps
  the remaining screen. A narrow screen also shows the Group by field count as a
  number rather than spelling out the fields (#3376, #3430, thanks @elizabetdev!).
- **MCP tools stop leaving you to guess**: `clickstack_list_sources` now returns
  each source's database-qualified `table` (and `database` for metric sources),
  the `clickstack_sql` examples use `<table>` and `<timestampColumn>`
  placeholders instead of `otel_logs` and `TimestampTime`, and unknown-table
  errors point back at `clickstack_list_sources`. Every tool input is described,
  descriptions that only restated schema constraints are gone, tool descriptions
  fit under Claude Code's 2 KB limit, every tool declares whether it is
  read-only, destructive, idempotent and open-world so a client knows what
  calling it will do, and the server advertises a title, description, website URL
  and icon in its initialize response and records the response size of each tool
  call (#3354, #3394, #3395, #3396, #3408, thanks @squaredg!).
- **More of the UI on ClickHouse's click-ui badges**: the sidebar "Beta", "UTC"
  and instance label badges, the "Latest", "New" and "Breaking" badges in What's
  new, the Kubernetes dashboard and its node, namespace and pod drawers, the
  model, provider, tool, agent and chat role badges in the LLM views, dashboard
  and alert tags along with the settings badges, the metric explorer, the chart
  series and formula editors, the tile alert editor, the materialised view
  indicator, modal and config pills, the span kind in the row side panel, the
  exception breadcrumb status and level chips and the AI Assistant
  "Experimental" label all now use the click-ui `Badge` (#3363, #3373, #3378,
  #3398, #3417, #3420, thanks @hoorayimhelping!).

### 🐛 Bug Fixes

- **A sub-second search start no longer drops rows**: the time filter start is
  floored to the precision of a coarse timestamp column (DateTime, or DateTime64
  below millisecond) when a finer column also filters the range, so a sub-second
  start keeps the rest of that tick. The external API v2 search `maxResults` cap
  is configurable now through `EXTERNAL_API_SEARCH_MAX_RESULTS`, defaulting to
  the previously hardcoded 2000 (#3381, thanks @vinzee!).
- **Percentile aggregations render as a function ClickHouse has**: a chart config
  with `aggFn: 'p95'` compiled to the nonexistent `p95If`, so `p50`, `p90`, `p95`
  and `p99` now render as `quantile` at the matching level. The AI assistant
  returns percentiles with a level instead of a bare `quantile` (median), and v1
  metric chart conversion keeps the percentile level (#3357, thanks @octo47!).
- **Legacy `STATUS_CODE_ERROR` spans count as errors**: the Services and LLM
  dashboards undercounted errors from collectors that emit the long status form.
  The errored-span definition now lives in one place and matches both that value
  and the short `Error` form (#3181, thanks @alex-fedotyev!).
- **Multi-column ORDER BY without a direction**: ordering by several columns with
  no explicit asc/desc caused a query error, and the table's sort state is now
  tracked correctly (#3371, thanks @pulpdrew!).
- **Removing a column keeps the rest of a multi-field sort**: when the column you
  remove is one field in a multi-field sort, only that field is dropped from the
  sort, leaving the other fields in place (#3431, thanks @elizabetdev!).
- **Expanding a row on a table with an `id` column**: row details now keep the
  internal WHERE-clause id instead of having it overwritten by the raw value of a
  string `id` column (#3386, thanks @wanjinhao1!).
- **The trace waterfall follows the span you opened**: the waterfall stuck on the
  previously opened span when another span of the same trace was opened,
  including from a session replay. Opening a different result now selects that
  result's span — even when the waterfall stays mounted on cached data — and
  closing the result clears the selection (#3285, thanks @bahltushar!).
- **The ClickHouse proxy forwards request bodies as it read them**: the bytes
  consumed by the proxy's body parsers are passed on without changing JSON
  values, form fields or text encodings, request framing is kept in sync with
  inflated bytes, and an unparsed multipart stream is preserved as it is (#3383,
  thanks @adityareddy-dev!).
- **The time picker keeps the year you chose**: a selected date range no longer
  resets to the current year — the range text includes the year when the range
  isn't in the current year or reaches into the future, so it survives being
  re-parsed (#3356, thanks @karl-power!).
- **Applying a time range no longer shifts it**: time picker ranges are read and
  shown in the display time zone, so a range applied while timestamps were shown
  in UTC no longer comes back shifted for users west of UTC (#3445, thanks
  @karl-power!).
- **Multi-line SQL survives a search replay**: search replay links now preserve
  multi-line SQL (#3382, thanks @pulpdrew!).
- **Values under 1,000 are no longer abbreviated**: a value between 500 and 999
  was rounded off to "0.5k" or "0.8k" on chart axes and anywhere the large
  number format is used, in the app and in the CLI's terminal charts. Those
  values now read in full (#3434).
- **Release marker tooltips wrap long values**: a long value in a release marker
  tooltip wraps instead of overflowing the tooltip (#3391, thanks @MikeShi42!).
- **The demo connection points at the new demo ClickHouse**: "Connect to Demo
  Server" now opens a connection to the current demo ClickHouse instance (#3419,
  thanks @pulpdrew!).
- **`clickstack_sql` binds the bucket-size parameters it advertises**:
  `{intervalSeconds:Int64}`, `{intervalMilliseconds:Int64}`, `$__interval_s`,
  `$__timeInterval` and `$__timeInterval_ms` used to fail with "Substitution
  intervalSeconds is not set" — including in the tool's own time-series example
  (#3353, thanks @squaredg!).
- **Alerts on a saved search created over MCP read its filter as Lucene**: when
  `clickstack_save_saved_search` created a search without a `whereLanguage`, the
  field was left unset and an alert on that search parsed the saved Lucene filter
  as SQL. New searches now store `lucene` explicitly (#3404).
- **The collector stops logging `ParseJSON` errors for non-JSON logs**: a log
  body containing braces but no JSON — a Go struct or Python dict dump, say —
  logged a syntax error for every line. JSON extraction now only matches objects
  that start with a quoted key, and remaining parse failures in that statement
  group are silenced (#3336).

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.41.0 → 2.42.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2420)
- `@hyperdx/app` 2.41.0 → 2.42.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2420)
- `@hyperdx/cli` 0.7.0 → 0.8.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/cli/CHANGELOG.md#080)
- `@hyperdx/common-utils` 0.31.0 → 0.32.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/common-utils/CHANGELOG.md#0320)
- `@hyperdx/otel-collector` 2.41.0 → 2.42.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2420)

<!-- /hyperdx-package-list -->

## v2.41.0 — 2026-10-09

<!-- hyperdx-release-notes version=2.41.0 inputs=3cd9796f20ec -->

**Query attribution and a session secret change**

Every ClickHouse query HyperDX runs — PromQL included — is now tagged with the
part of the product that issued it, so a row in `system.query_log` tells you
which dashboard, tile, search or alert put that load on your cluster. PromQL
sources also pick up the "Minimum auto granularity" setting that metric sources
already had, so charts left on auto granularity stop inferring buckets finer
than your scrape interval. This release also restores Map attribute
autocomplete on tables guarded by a ClickHouse row policy, where the search bar
and the chart, alert and dashboard-filter editors had stopped suggesting any
keys at all. If you run HyperDX with authentication enabled, set
`EXPRESS_SESSION_SECRET` before upgrading — the API no longer falls back to a
public default secret.

### 💥 Breaking Changes

- **The API no longer signs sessions with a public default secret**:
  `EXPRESS_SESSION_SECRET` used to fall back to the public value `hyperdx is
  cool 👋`. With authentication enabled, leaving it unset — or setting it
  explicitly to that old public value — now gets a random secret generated at
  startup and reported once in the logs, which means restarting the API signs
  every user out and replicas do not share sessions between them. Set it to a
  random string (`openssl rand -hex 32`) in any deployment with authentication
  enabled; the public value remains available only in the no-auth local demo
  (#3129, thanks @28Hus!).
- **AI assistant calls are traced with the GenAI semantic conventions**: with
  the AI SDK upgraded to v7, HyperDX now emits `invoke_agent`, `chat` and
  `execute_tool` spans carrying `gen_ai.*` attributes in place of the legacy
  `ai.*` span shape, and team and user attribution moves from
  `ai.telemetry.metadata.*` to `hyperdx.team.id` and `user.id`, plus
  `gen_ai.conversation.id` when a session is known. Update any saved search,
  alert or dashboard keyed on the old `ai.*` span names or attributes (#3261).

### ✨ New Features

- **Attribute ClickHouse queries to the dashboard, search or alert behind
  them**: every query HyperDX issues now carries a small JSON `log_comment` and
  a `query_id` beginning with `hdx-`, naming the surface that asked — a
  dashboard and tile, a saved search, an alert, an MCP tool, the chart explorer,
  session replay or a field lookup — along with the source id and, from the
  server, the trace id of the request. Group `system.query_log` by
  `JSONExtractString(log_comment, 'surface')` to see where your read load
  actually goes, or read the `query_id` straight out of `system.processes` to
  name a query while it is still running, with no JSON parsing needed. PromQL
  queries are attributed the same way, whether they run through the
  `prometheusQuery`/`prometheusQueryRange` table functions or ClickHouse's
  Prometheus HTTP API, so a PromQL-backed dashboard, tile or search shows up in
  the same accounting as the rest. The exception is the probes that skip
  settings processing — the `system.settings`, server version and
  Cloud-detection checks, and the onboarding connection test — which get a
  `query_id` but an empty `log_comment` (#3155, #3300, thanks @tommyzli!).
- **Minimum auto granularity on PromQL sources**: a PromQL source can now set a
  "Minimum auto granularity", as a metric source already could, and it floors
  the step of any chart left on auto granularity so a short date range cannot
  infer buckets finer than your metrics actually arrive. `$__rate_interval` now
  takes that value as the source's scrape interval instead of always assuming
  15s — still 15s when the setting is left unset — and a granularity you choose
  explicitly on a tile is never changed (#3292, thanks @karl-power!).
- **A series limit for PromQL charts**: the Display Settings drawer now offers a
  Series Limit on PromQL line, stacked bar, pie and bar charts, so a query that
  fans out over hundreds of series stays readable. Line and stacked bar charts
  keep the top N series by peak value — leave it empty for the default of 250,
  or set 0 for unlimited — while pie and bar charts keep the N largest slices or
  bars, and show all of them when it is left empty (#3294, thanks
  @karl-power!).
- **A series mode for builder heatmaps**: a heatmap built in the chart builder
  now offers a series mode, so the tile can be driven by the series your query
  returns rather than only by the single distribution it plotted before. The API
  and the MCP tools understand the new mode too, so a heatmap saved with it
  renders and queries the same way outside the app. A PromQL source can drive a
  series-mode heatmap as well, so a PromQL query's series can be read as a
  heatmap rather than only as lines (#3291, #3298, #3313, thanks @pulpdrew!).
- **Stacked line charts**: time series tiles gain a stacked line (stacked area)
  display type, so a set of series can be read as a total and its composition
  on one chart rather than as separate lines you add up by eye. The app, the
  API and the CLI all understand the new display type (#3290, thanks
  @pulpdrew!).
- **Single-select dashboard filters**: a dashboard filter can now be configured
  to take one value at a time instead of a set, so a filter that is only ever
  meant to scope the dashboard to a single value behaves that way for everyone
  using it (#3295, thanks @pulpdrew!).
- **A PromQL variable format that escapes to suit the filter**: a dashboard
  variable used in a PromQL expression now has a `promql` format that escapes
  its value according to whether the filter it comes from is single- or
  multi-select, so one expression holds up whether the variable resolves to a
  single value or to several (#3297, thanks @pulpdrew!).
- **Choose how property keys are ordered in the row side panel**: the JSON
  viewer sorts keys alphabetically, which is the right default for a wide
  ClickHouse `Map(...)` column such as `ProfileEvents` but hides the order the
  columns are stored in. The properties view options menu now offers "Sort keys
  A–Z", "Sort keys Z–A" and "Original order", and your choice persists with the
  viewer's other options. Array elements keep their index order in every mode,
  and in "Original order" integer-like keys — HTTP status codes, say — still
  list first in ascending order, since that is how parsed JavaScript objects
  order their keys (#3126, thanks @MikeShi42!).
- **Label each instance in the tab title and sidebar**: operators running more
  than one HyperDX — one per region, say — can now set
  `NEXT_PUBLIC_INSTANCE_LABEL` to a short label such as "UK", which is appended
  to the browser tab title and shown in the sidebar, so a wall of tabs tells you
  which instance you are looking at. It is empty by default and changes nothing
  unless you set it; the sidebar shows the label only while the sidebar is
  expanded, where it takes the place of the UTC badge when both are set (#3250,
  thanks @arj22!).

### 🧪 Experimental

- **Onboarding detects a PromQL source for you**: with PromQL enabled
  (`NEXT_PUBLIC_ENABLE_PROMQL=true`), onboarding's source auto-detection now
  also creates a PromQL source for a ClickHouse TimeSeries engine table. It
  prefers `prometheus.metrics`, the table the ClickHouse Prometheus docs
  suggest, then one named `metrics_ts`, and otherwise takes the only TimeSeries
  table on the connection — and a service that has nothing but a TimeSeries
  table is no longer sent off to manual source setup (#3310, thanks
  @karl-power!).
- **A default PromQL source is provisioned only where PromQL is on**: a
  `DEFAULT_SOURCES` entry of kind `promql` is now skipped unless
  `ENABLE_PROMQL=true`, so one sources list can carry a PromQL source and still
  be used on deployments that have PromQL turned off, where it simply is not
  created (#3311, thanks @karl-power!).

### 🔧 Improvements

- **A trace's total duration in the waterfall controls bar**: the trace
  waterfall now shows how long the whole trace took in wall-clock terms, right
  in its controls bar, so you can size up a trace without reading it off the
  timeline (#3051, thanks @milansanjeev!).
- **Heatmaps respect explicit and minimum granularity**: a heatmap now honours
  the granularity you set on the tile, and the minimum auto granularity its
  source carries, when it buckets time, rather than choosing its own interval
  regardless (#3305, thanks @pulpdrew!).
- **Heatmap value and count edited in the chart editor**: a heatmap's value and
  count inputs now sit inline in the chart editor form, alongside the rest of
  the tile's settings, rather than apart from them (#3277, thanks @pulpdrew!).
- **Rename a dashboard or saved search by clicking its title**: the pencil
  button is gone — click the name where it sits to edit it in place, with Enter
  or a click away to save and Escape to revert (#3278, thanks @elizabetdev!).
- **The metric drill-down warning can be dismissed for good**: drilling down
  from a metric chart whose source has no correlated log source shows a warning,
  and closing it now hides it permanently in that browser instead of having it
  return on the next drill-down. Clicking through several times no longer stacks
  copies of the warning either (#3304, thanks @knudtty!).
- **`clickstack_list_metrics` is faster and no longer fails at the deadline**:
  the MCP metric listing scans metric names only — about 9x fewer bytes read per
  kind — fetches unit and description just for the page it returns, and scans
  kinds in parallel. When the time budget runs out it returns the kinds that
  finished, reports the rest in `partialFailure`, and hands back a `nextCursor`
  that resumes at the kind that timed out instead of failing the whole call; it
  also stops dropping later kinds when one kind exactly fills a page. Both
  `clickstack_list_metrics` and `clickstack_describe_metric` now get 30s rather
  than 10s, matching the other MCP query tools (#3260).

### 🐛 Bug Fixes

- **Map key autocomplete works again on tables with a row policy**: ClickHouse
  refuses the `mergeTreeTextIndex` lookup with `ACCESS_DENIED` on any table
  carrying a row policy, and key discovery treated that as "no keys" rather than
  trying anything else, so autocomplete offered nothing for `Map` columns such
  as `ResourceAttributes` on those tables. A failed text index read now falls
  through to the remaining strategies, reading keys from the policy-filtered
  source table and skipping the key rollup table the policy does not cover
  (#3268).
- **The filter sidebar keeps the Map keys you are most likely to want**: where a
  text index serves key discovery, the keys were grouped and cut off at the
  limit with no ordering at all, so a `Map` column holding more keys than the
  limit showed an arbitrary subset of them. Both of those paths now order by
  `sum(cardinality) DESC`, keeping the most frequent keys, as the key rollup
  path already did (#3254, thanks @BilalAtique!).
- **Map key lookups stop serving one caller another's shortened list**: the
  metadata cache keyed a column's Map keys without recording how many had been
  asked for, so MCP discovery and the AI assistant's field discovery, which
  request different numbers of keys, could each be handed the other's cached
  answer and work from fewer keys than they asked for. The requested limit is
  now part of the cache key (#3339, thanks @qoega!).
- **Plain searches against a FixedString column such as a trace id run again**:
  a bare search term compiled to `hasToken(lower(TraceId), ...)`, which
  ClickHouse rejects on a FixedString column, so searching an OTel TraceId
  errored instead of returning the rows. Those haystacks are now cast to
  `String` first (#3271, thanks @milansanjeev!).
- **Heatmap hover follows the cell under the cursor**: hovering a heatmap now
  highlights and describes the cell you are actually pointing at, instead of a
  neighbouring one (#3273, thanks @pulpdrew!).
- **Services charts show that they are refreshing**: the Services dashboard's
  list-bar and latency histogram charts kept their previous data through a
  refresh with no sign that anything was loading, and the histogram could flash
  "Loading Chart Data..." in place of the chart. Both now hold their data on
  screen and pulse while the refetch runs, like every other chart
  (#3229, thanks @Harshul1484!).
- **Consistent source kind labels on the Sources page**: the source form's data
  type options and the sources list now read Logs, Traces, OTel metrics,
  Sessions and PromQL, so the names match between the two and "OTel" is spelt
  the same way everywhere (#3257, thanks @teeohhem!).
- **`clickstack_describe_source` returns partial results instead of timing
  out**: the MCP describe deadline is now 30s, matching the other MCP query
  tools, and hitting it no longer throws away the work. The tool returns the
  schema and samples it managed to gather, marked `partial` with the
  `skippedStages` it had to drop, and only reports a timeout error when the
  column schema never loaded at all (#3259).
- **The trace breakdown tool stops at the MCP timeout and says why**:
  `clickstack_trace_top_time_consuming_operations` now runs its queries under
  the MCP request timeout and its `max_execution_time` ceiling, which a source's
  `querySettings` can no longer override, so the tool can no longer hang past
  the deadline. A timeout now comes back with guidance to shorten the window or
  narrow `parentFilter` rather than a misleading "invalid SQL" hint, and the
  client-side `Timeout error.` carries that hint in every MCP tool. Sources
  whose `timestampValueExpression` spans several columns, including a leading
  Date column such as `EventDate, EventTime`, also return correct breakdowns
  now (#3258).

### 📦 Build / Packaging

- **The app bundles ClickHouse's click-ui design system**: `ClickUIProvider` is
  now mounted alongside the existing Mantine provider, following HyperDX's own
  colour mode rather than persisting a theme of its own. The "open an issue on
  GitHub" link in error messages and the alert state badges are the first
  components built on it — a fired alert now shows a solid red badge and an
  evaluation error a light red one (#3262, #3314, thanks @hoorayimhelping!).

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.40.0 → 2.41.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2410)
- `@hyperdx/app` 2.40.0 → 2.41.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2410)
- `@hyperdx/cli` 0.6.4 → 0.7.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/cli/CHANGELOG.md#070)
- `@hyperdx/common-utils` 0.30.0 → 0.31.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/common-utils/CHANGELOG.md#0310)
- `@hyperdx/otel-collector` 2.40.0 → 2.41.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2410)

<!-- /hyperdx-package-list -->

## v2.40.0 — 2026-10-01

<!-- hyperdx-release-notes version=2.40.0 inputs=b95c34cd6847 -->

**Trace logs tab and multi-expression PromQL**

The event side panel now has a "Trace logs" tab, listing a trace's logs as a flat
chronological table instead of leaving you to hunt for them among the spans in
the waterfall. A PromQL chart can now hold more than one expression, so you can
compare related series on the same axes instead of spreading them across
separate tiles. A metric source can also set a minimum auto granularity, so a
short date range no longer auto-infers buckets smaller than the interval your
metrics arrive on and leaves you with a sparse, steppy series. Search gets a
tidier bar and a toolbar that stays put as a long query wraps, the dashboards
list gains tabs, sorting and tag filtering, and the `hdx chart` command picks up
the compact duration axis labels the web app already uses, so a tick reads "13m"
instead of "13.33min". The bundled OTel collector also ships with the StatsD
receiver compiled in, ready for a custom pipeline to ingest StatsD and
DogStatsD metrics directly.

### ✨ New Features

- **A "Trace logs" tab in the event side panel**: any row carrying a trace id
  that resolves a log source — a span, through the trace source's correlated log
  source, or a log through its own — now gets a tab listing the trace's logs as
  a flat chronological table over the same window the waterfall uses, so a
  log-heavy trace no longer buries them among the green rows interleaved in the
  waterfall. The tab lists the trace unfiltered and sorts ascending, which inside
  a trace is execution order; "Open in search" hands the same query — same
  source, same trace, same window — to the search page for anything narrower,
  and picking a log opens it in the panel (#3127, thanks @MikeShi42!).
- **Choose what a click on a search result does**: a new Preferences → Search
  results → Row click setting keeps `Open side panel`, the existing behaviour,
  by default, or can be set to `Expand inline` so a row click expands the row
  where it sits — the chevron's 16px hit target is hard to aim at while scanning
  logs. With inline expansion on, the side panel moves to a hover button on the
  row, stays one click away from an expanded row, and keeps taking row clicks
  while it is open (#3117, thanks @MikeShi42!).
- **`MATERIALIZED` and `ALIAS` columns in the row details panel**: ClickHouse
  leaves those columns out of `SELECT *`, so the row details panel never showed
  them. A new "Show materialized and alias columns" item in the properties view
  options menu, off by default, asks for them along with the rest of the row. It
  has no effect on a source with a Known Columns List, and a value the source's
  own query settings give for either setting wins; if a row fails to load while
  the option is on — a `readonly = 1` connection user, say, or an `ALIAS` column
  that cannot be evaluated — the error state offers to turn it back off (#3231,
  thanks @BilalAtique!).
- **Plot several PromQL expressions on one chart**: a PromQL chart is no longer
  limited to a single expression, so related queries can share one set of axes
  rather than one tile each (#3146, thanks @pulpdrew!).
- **PromQL number tiles take instant queries and reductions**: a number tile
  backed by PromQL can now run an instant query, or reduce a range query down to
  the single value the tile shows, so a PromQL expression fits a number tile as
  readily as it fits a time series (#3169, thanks @pulpdrew!).
- **Sparklines behind PromQL number tiles**: a number tile backed by a PromQL
  range query can now draw that range as a sparkline behind the value, so the
  tile shows where the number came from as well as what it currently is (#3178,
  thanks @pulpdrew!).
- **Table tiles on PromQL sources**: a tile backed by a PromQL source can now be
  displayed as a table, so a query's series can be read as rows and values
  rather than only as a chart (#3238, thanks @pulpdrew!).
- **Pie and bar tiles on PromQL sources**: a tile backed by a PromQL source can
  also be displayed as a pie or a bar chart, so a query's series can be compared
  as shares of a whole or side by side rather than only over time (#3253, thanks
  @pulpdrew!).
- **Macros in PromQL charts**: a PromQL chart now expands macros in its
  expression, so the same templating the rest of your charts are built with is
  available to PromQL queries too (#3244, thanks @pulpdrew!).
- **Markdown tiles pick up dashboard variables**: a dashboard's variables are now
  substituted into its markdown tiles, so a tile's text can name the service,
  environment or whatever else the dashboard is currently scoped to instead of
  going stale the moment you change a filter (#3246, thanks @pulpdrew!).
- **A per-source floor for auto granularity**: a metric source can now set a
  "Minimum auto granularity" (Team Settings → Sources → your Metrics source) so
  that auto-inferred time buckets never go below it. That helps when the
  underlying metric is reported on a fixed interval — a 60s scrape, say — where
  a short date range could otherwise infer a smaller bucket than the interval
  and render a sparse, steppy series that alternates real samples with empty
  buckets, much like Grafana's per-datasource "Min interval". Left unset, the
  default, nothing changes, and an explicit granularity chosen on a tile is
  never affected (#3149, thanks @arj22!).
- **StatsD metrics from your own collector pipeline**: the OTel collector now
  has the `statsdreceiver` compiled in, ready to reference from a custom
  pipeline supplied via `CUSTOM_OTELCOL_CONFIG_FILE` to ingest StatsD and
  DogStatsD metrics directly, without a separate StatsD-to-OTLP bridge. The
  change is purely additive: no default pipeline or behaviour changes on its own
  (#3100, thanks @arj22!).

### 🔧 Improvements

- **Search row-selection checkboxes appear on hover**: the multi-select checkbox
  now fades in when you hover a row or move keyboard focus to it, and is a little
  smaller, so its column costs less horizontal room. Selecting any row reveals
  every checkbox so shift-click ranges stay aimable, touch devices keep them
  visible, and the cell holds its width in every state so nothing reflows under
  the cursor (#3164, thanks @MikeShi42!).
- **A less cluttered search bar**: the `WHERE` label duplicated the SQL
  placeholder already in the input, and the `/` keycap overlay sat on top of long
  queries and clipped them, so both are gone. Pressing `/` or `s` still focuses
  the search input (#3168, thanks @elizabetdev!).
- **A reworked dashboards list**: a tagged dashboard is now listed once in the
  grid rather than repeated under every tag it carries, and tags became a filter
  behind a Tags button with a count badge, showing only dashboards that carry
  every tag you select. Favourites moved out of a pinned row of cards into an
  "All / Favorites / My dashboards" tab strip, a sort control offers last updated
  (the default), name and recently created, and Import and New dashboard now sit
  in the page header (#3199, thanks @elizabetdev!).
- **Live tail time presets reach 6h**: the time picker capped live tail at 1h,
  even though longer ranges already worked when set from the URL — 3h and 6h are
  now offered. Anything above that stays disabled, and now says why with a "Not
  available for Live Tail" tooltip, since each refresh tick re-queries the whole
  window and a 12–24h scan every 10 seconds is more than it is worth. The toggle
  beside the presets is also renamed from "Relative Time" to "Live tail ranges",
  which is what it actually controls — which intervals are on offer, not whether
  live tail is running (#3219, thanks @krishs01!).
- **The external API's rate limit is configurable**: the cap on `/api/v2/*`
  requests can now be set with `EXTERNAL_API_RATE_LIMIT_MAX`, so a busy
  integration or an export job no longer has to live within a fixed ceiling. It
  defaults to 100 requests per minute, the value that was previously hardcoded,
  so nothing changes unless you set it (#3200, thanks @vinzee!).
- **Map attribute columns are labelled by their key**: adding a Map attribute
  such as `ResourceAttributes['service.name']` as a column from the filters
  sidebar or the row side panel now writes it into the SELECT as
  `ResourceAttributes['service.name'] AS "service.name"`, so the results column
  reads `service.name` rather than
  `arrayElement(ResourceAttributes, 'service.name')`. The alias is visible and
  editable in the SELECT, queries you type by hand are left alone, and a key
  named like a table column, or already used as a name in the SELECT, is added
  without an alias (#3163, thanks @DevShoaib78!).
- **Map key autocomplete stops scanning whole tables**: discovering the keys in
  a `Map` column only applied a time predicate when the caller had both a date
  range and a timestamp expression to hand, so otherwise its sampling query ran
  without a `WHERE` clause and touched every part of the table. It now falls
  back to the last 24 hours when no date range is given, and skips the raw scan
  altogether when there is no timestamp expression to filter on; the chart,
  alert and dashboard-filter editors pass the source and date range they already
  have, so keys keep autocompleting there (#3082, thanks @niladrix719!).

### 🐛 Bug Fixes

- **Search results no longer go blank after expanding and collapsing rows**: a
  row and its inline expansion share one virtual index, and the expansion left
  its own height cached against that index once it collapsed, so every
  expand/collapse shrank the render window a little further until scrolling
  showed a handful of rows above empty space. The two are now measured as a
  single unit (#3171, thanks @MikeShi42!).
- **The Search page stops growing in memory with Live Tail on**: every refresh
  added CSS rules for the SELECT and ORDER BY editors that were never cleaned
  up, so a Search tab left open on Live Tail could grow by gigabytes of browser
  memory. The rules are now removed with the editors (#3193, thanks
  @jordan-simonovski!).
- **Filter distribution percentages say only what the sample backs**: the "Show
  distribution" labels read `<1%` both when the sample genuinely found a value
  rare and when it turned up no matching rows at all, so the two were
  indistinguishable. A `<1%` label now means the former, and a value that its
  field's own filter has narrowed the results down to reads 100% (#3230, thanks
  @jordan-simonovski!).
- **Event deltas no longer fail on Distributed tables**: making a selection in
  event deltas failed when the source's table is a `Distributed` table. It now
  works there as it does against a local one (#3235, thanks @karl-power!).
- **Toolbar controls stay level with a growing query field**: the date pickers,
  Run button and nearby row actions now stay aligned with the first line of a SQL
  or Lucene field as it wraps onto several lines, instead of sliding down with it.
  Sessions also leaves room for a taller search bar (#3151, thanks
  @elizabetdev!).
- **Dashboard tiles show when they are refreshing**: during a dashboard refresh
  the number, bar and pie tiles held the previous result on screen with nothing
  to say new data was on its way, so a stale value looked current, while the
  table and heatmap tiles went further and cleared what they were showing for a
  loading message until the new result arrived. All five now keep what they are
  showing and pulse while the refetch runs, as line and stacked-bar time charts
  already did (#3211, #3212, #3221, thanks @Harshul1484!).
- **Axis ticks keep their decimals on large values**: a tick at or above 1k was
  rounded to a whole number whatever the chart's Number Format asked for, so
  nearby values such as 950 and 1080 could both read `1k`. Ticks now carry as
  much precision as the width of the axis allows, in the web app and in the
  CLI's terminal charts, and a tightly fitted Y axis no longer shows two ticks
  with the identical label (#3162, thanks @arj22!).
- **Y-axis ticks stay evenly spaced and cleanly rounded**: a chart's Y axis could
  space its ticks unevenly or land them on fractional values — `0, 300, 1k` where
  `0, 250, 500, 750, 1k` reads far better — and could repeat a label across two
  of them. Ticks now round to clean, evenly spaced, always-distinct values
  (#3172, thanks @arj22!).
- **Terminal charts use compact duration labels**: duration-formatted charts in
  `hdx chart` fell through to the wide duration formatter for their axis ticks,
  so they rendered "13.33min" where the web app renders "13m". The CLI now
  matches the web app's formatting (#3158, thanks @arj22!).
- **Gauge and sum metric charts group by `MATERIALIZED` and `ALIAS` columns**:
  grouping or selecting one of those columns on a gauge or sum metric chart
  failed with `Unknown expression identifier`, because the intermediate query
  did not carry the column through. Both now work as any other column does
  (#3191, thanks @jordan-simonovski!).
- **A metric or column named like "settings" no longer corrupts a query**: a
  query was split at the first "settings" found anywhere in it, including inside
  a string or an identifier, so a multi-series metric chart on a metric such as
  `app.settings.reloads` produced SQL with an unterminated string, and a SQL
  filter on a column such as `AppSettings` was rewritten to reference `App`. The
  `SETTINGS` keyword now has to stand alone outside quotes to be treated as one
  (#3216, thanks @breken-ai!).
- **The chart editor offers only PromQL sources in PromQL mode**: the source
  picker listed every source, including ones a PromQL query cannot be run
  against, so a chart switched to PromQL could be pointed at a source that was
  never going to answer it. It now offers only the sources that support PromQL
  (#3185, thanks @pulpdrew!).
- **The row side panel honours its source's query settings**: the lookup that
  fetches a row for the side panel now runs with the query settings configured
  on that source, as the rest of the queries against it already do (#3234,
  thanks @pulpdrew!).
- **Trace waterfalls over MCP stop scanning the whole retention window**: the
  `clickstack_trace_waterfall` tool now carries the search window into its span
  and correlated-log queries so ClickHouse can prune partitions, and puts a
  `max_execution_time` ceiling over them. It first probes the trace's span
  extent, so a trace older than the default window — or one that ran for longer
  than an hour — still resolves in full rather than as a partial tree, while the
  fetch window stays clamped to the recent tail so a reused or all-zero
  `traceId` from an uninstrumented emitter cannot widen the scan back towards
  the retention edge or stitch unrelated occurrences into one tree. An empty
  result now names the action that would fix it, passing an explicit
  `startTime`, instead of suggesting you widen the window, a failed probe is
  surfaced rather than swallowed, and a ClickHouse query timeout is reported as
  a server error rather than a user one (#3116).
- **Mobile browsers no longer open the app zoomed out**: the page's viewport
  initial scale is now 1, so the app loads at full size on a phone or tablet
  instead of at 75% (#3249, thanks @elizabetdev!).

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.39.1 → 2.40.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2400)
- `@hyperdx/app` 2.39.1 → 2.40.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2400)
- `@hyperdx/cli` 0.6.3 → 0.6.4 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/cli/CHANGELOG.md#064)
- `@hyperdx/common-utils` 0.29.0 → 0.30.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/common-utils/CHANGELOG.md#0300)
- `@hyperdx/otel-collector` 2.39.1 → 2.40.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2400)

<!-- /hyperdx-package-list -->

## v2.39.1 — 2026-09-19

<!-- hyperdx-release-notes version=2.39.1 inputs=75536f4ab390 -->

**Chart label clipping and image build fixes**

This release unblocks the all-in-one and local Docker images, which copied node's
entire `/usr/lib` over the ClickHouse base image and stopped building altogether
once the two landed on different Alpine point releases. Charts whose Y axis is
formatted as a duration could also render a label wider than the axis has room
for, leaving a value like "13.33min" cut off; those ticks now fit the space
available.

### 🐛 Bug Fixes

- **Duration axis-tick labels keep within the chart's width budget**:
  duration-formatted Y-axis labels, for example "13.33min", could render wider
  than the axis area allows and get clipped. They now use the same compact
  formatter already used by the heatmap chart's axis (#3148, thanks @arj22!).

### 📦 Build / Packaging

- **All-in-one and local images stop clobbering the base image's libraries**:
  the images copied the whole `/usr/lib` out of the node base image, overwriting
  ClickHouse's own `libapk.so`, `libssl`, `libcrypto` and `libz` and failing
  every build with `Error relocating /sbin/apk` once the two Alpine versions
  drifted apart. Only `libstdc++` and `libgcc` are now installed, from the
  image's own Alpine release, which also stops ClickHouse's OpenSSL being
  silently swapped for node's (#3157).

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.39.0 → 2.39.1 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2391)
- `@hyperdx/app` 2.39.0 → 2.39.1 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2391)
- `@hyperdx/otel-collector` 2.39.0 → 2.39.1 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2391)

<!-- /hyperdx-package-list -->

## v2.39.0 — 2026-09-18

<!-- hyperdx-release-notes version=2.39.0 inputs=2256f8233039 -->

**Chart alerts and required dashboard filters**

You can now create an alert directly from a chart in the explorer, without first
saving it to a dashboard tile or a saved search — build the query, add an alert,
and it carries its own chart config with it. Dashboard filters can now be
configured as required rather than optional, so a dashboard that is only
meaningful once it has been scoped can say so, and a dashboard's time range can
now be saved as a relative window such as the last hour instead of the dates it
happened to be showing. The bundled OpenTelemetry collector also ships with the
spanmetrics connector compiled in, so you can derive call-count and duration
metrics from the spans it already receives — that matters most if you ingest
Datadog Agent traces through the existing `datadogreceiver`, where until now
there was no way to get RED metrics out of that trace data once it had landed.
Alert webhooks now report the condition an alert actually evaluates, so
`{{sourceQuery}}` no longer arrives empty for alerts defined by a per-series
condition, and an incident.io webhook left without a body is no longer rejected
on every delivery; the LLM dashboard gains an end-user filter and much faster
tiles. If you run PromQL against your own ClickHouse, read the breaking change
below before you upgrade.

### 💥 Breaking Changes

- **PromQL against ClickHouse now goes through its Prometheus HTTP API**:
  ClickHouse-backed `/query` and `/query_range` proxy to the connection's
  `/prometheus/api/v1/*` endpoint — the `prometheus_api_v1` HTTP handler, which
  arrived in ClickHouse 26.8 — rather than calling the
  `prometheusQuery`/`prometheusQueryRange` table functions. ClickHouse holds the
  Prometheus API forward-compatible while the TimeSeries engine is in preview,
  which the table functions and the inner-table schema are not, so this is the
  durable path. The bundled ClickHouse images move to 26.8; if your ClickHouse
  connection points at a server you run yourself, get it onto 26.8 or newer with
  that handler enabled before upgrading, or ClickHouse-backed PromQL queries
  will fail. The `database` and `table` query parameters are forwarded, so one
  handler serves any TimeSeries table (#3142, thanks @knudtty!).

### ✨ New Features

- **Alerts straight from the chart explorer**: build a chart on `/chart` — logs,
  traces or metrics, in the builder or in raw SQL — then add an alert, name it
  and create it, with no saved search or dashboard tile in the way. The alert
  persists its own chart config; on the alerts page it shows its name with a
  chart icon and links back to the explorer seeded with its query, and its detail
  page renders that query and edits both the alert's fields and the chart behind
  it in the full chart editor (#3069).
- **Dashboard filters can be marked required**: a dashboard filter can now be
  configured as required instead of optional, so a dashboard that only makes
  sense scoped to a particular value carries that expectation with it. The
  setting is carried through the schemas and APIs as well as the app, so a
  filter defined this way survives a round trip through the API (#3078, thanks
  @pulpdrew!).
- **Dashboards remember relative date ranges**: a dashboard can now be saved
  with a relative time range — the last hour, the last day — rather than the
  fixed dates it was showing when you saved it, so it reopens on a window
  anchored to now every time you come back to it. Like the filter settings, the
  range is carried through the schemas and APIs as well as the app (#3073,
  thanks @knudtty!).
- **Span metrics from your own collector pipeline**: the OTel collector now has
  the `spanmetricsconnector` compiled in, ready to reference from a custom
  pipeline supplied via `CUSTOM_OTELCOL_CONFIG_FILE` to compute call-count and
  duration (RED) metrics from spans — including the Datadog Agent traces the
  `datadogreceiver` ingests. The change is purely additive: no default pipeline
  or behaviour changes on its own (#3044, thanks @arj22!).
- **Filter the LLM dashboard by end user**: a user filter now sits alongside the
  existing session filter, listing the distinct users seen on LLM spans in the
  searched range and scoping every tab to the one you pick, including the Errors
  tab's correlated log events. Users are resolved the same way the "Top Users"
  chart groups them, so a value from the dropdown always matches the rows that
  produced it, and the selection lives in the URL so a filtered view can be
  shared (#3104).
- **Pick rows out of the search results table**: you can now select rows in the
  search results table and copy or download just the ones you selected, rather
  than taking the whole result set (#3140, thanks @pulpdrew!).
- **Stored third-party tokens can be encrypted at rest**: a pluggable token
  encryption service now sits in front of the third-party tokens HyperDX keeps.
  Set `TOKEN_ENCRYPTION_KEY` to a 32-byte key, in base64 or hex, and they are
  encrypted with AES-256-GCM; leave it unset and they continue to be stored
  unencrypted as before (#3112, thanks @jordan-simonovski!).
- **A getting-started checklist in the sidebar**: recently created teams now get
  a context-aware checklist in the sidebar. It walks through the setup steps —
  connecting ClickHouse and getting data in — and then tracks the product
  milestones that follow: exploring your data, building a dashboard, setting up
  an alert and using the MCP server. Progress is recorded server-side, so a step
  counts whether you took it in the UI, through the REST API v2 or from an MCP
  tool, and the card can be dismissed, reappearing only if a new task joins the
  list. The checklist's has-data probe escapes the table and database names of
  the source it reads, so a maliciously named data source cannot inject SQL
  through it (#3084, #3128).
- **Dashboard tile alerts can be exported to Terraform**: the bulk export and the
  per-alert menu now include alerts attached to a dashboard tile, rather than
  skipping every alert that is not a saved-search one —
  `clickhouse_clickstack_alert` gained `source = "tile"` with
  `dashboard_id`/`tile_id` in provider 3.28.0. A file carrying a tile alert asks
  for `>= 3.28.0` and explains the hand edit its generated config needs; an
  export without one still installs on 3.25.x. A tile alert is withheld when its
  tile has a blank or duplicated name, since the provider's `tile_ids` map is
  keyed by tile name and omits those, or when its dashboard is provisioned, since
  provisioning rewrites those tiles wholesale (#3076, thanks
  @jordan-simonovski!).

### 🔧 Improvements

- **The metric name picker fills from the table's primary index**: opening the
  metric select no longer waits on an aggregation over your metrics data — names
  now stream out of the table's sparse primary index, so on a source reporting
  around 4,900 gauge metrics the first options appear in about 30ms rather than
  770ms, and the rest arrive progressively while a small spinner sits in place of
  the dropdown chevron. Browsing shows a subset weighted towards the metrics that
  actually carry data; typing switches to the exhaustive, relevance-ranked
  search, so any metric the index leaves out is still reachable by name. Where
  the index cannot be read at all — a server older than 24.2, a Distributed or
  non-MergeTree metrics table, or a primary key without `MetricName` — the picker
  falls back to the exhaustive listing, so no deployment loses it (#3025, thanks
  @MikeShi42!).
- **Tile previews can follow the dashboard's filters**: the tile editor can now
  apply the dashboard's current filter selections to its preview, so you edit a
  tile against the data the dashboard is actually showing rather than an
  unfiltered version of it (#3093, thanks @pulpdrew!).
- **Service map nodes are coloured by absolute error rate**: node colour no
  longer scales against the worst service on the graph, where a map whose worst
  service sat at 0.3% errors painted it the same deep red as one at 60% and a
  healthy service was indistinguishable from one with a trace of errors. A
  service with no errors now renders neutral grey rather than a pale red, the
  rest fall into three fixed buckets — under 1%, 1–5%, and 5% or above — and a
  service the map has no error data for, one that only calls others with no
  incoming requests in the window, renders hollow rather than filled, so
  "nothing measured" no longer looks like "nothing wrong". The error-rate legend
  now shows those four discrete steps, marks the 1% and 5% boundaries and adds a
  key for the hollow state; latency and throughput colouring is unchanged
  (#3125, thanks @MikeShi42!).
- **"Send test" fills in every webhook template variable**: the test payload now
  carries a sample value for every variable the form lists, so a body template
  can be checked before an alert ever fires. The documented guard for an
  optional number is now `{{#unless (eq thresholdMax undefined)}}` rather than
  `{{#if thresholdMax}}`, which treats a legitimate bound of `0` as absent
  (#3068, thanks @jordan-simonovski!).
- **Grouped alerts fetch their example log lines once per window**: a
  saved-search alert puts a handful of example log lines into the notification it
  sends, and that second query was being made while each message was built — so
  an alert grouped by service asked ClickHouse for the same lines once per
  breaching service, ten identical queries over the same data for ten services,
  because the query only ever filters by the saved search and the time window and
  never by the group. It now runs once and every notification for that window
  shares the answer. An alert catching up on skipped ticks still fetches lines
  for each window it backfills, since those genuinely differ, and ungrouped
  alerts are unaffected (#3111, thanks @jordan-simonovski!).
- **Alert tags are in the tags API, and tags can be asked for by resource
  type**: the tags applied to an alert are now returned by the tags API
  alongside the tags on your other resources, so they are listed and suggested
  wherever tags are. The endpoint is also scoped by resource type now, so a
  request can ask for the tags used on one kind of resource rather than every
  tag the team has (#3092, #3139, thanks @pulpdrew!).
- **Existing alerts are given a name and tags to match**: alerts gained a display
  name and tags of their own in the last release, and the API now backfills both
  on startup from the saved search or dashboard an alert watches, so alerts
  created before then are named and labelled without you revisiting each one. An
  alert that already carries a display name or tags is left untouched (#3029,
  thanks @SpencerTorres!).
- **The alerts page is paginated, and pages server-side**: `GET /alerts` now
  takes paging and filter parameters and applies them in the database, and the
  alerts page reads it a page at a time rather than pulling down every alert a
  team has and narrowing the list in the browser (#3134, #3136, thanks
  @pulpdrew!).
- **Newly seeded trace schemas come with text indexes**: the collector now adds
  text indexes when it seeds the trace schema, so searches over trace text are
  backed by an index from the start. Seeding only runs when the schema is
  created, so a deployment whose trace tables already exist is unchanged
  (#3096, thanks @knudtty!).
- **Much faster LLM dashboard tiles**: the dashboard tested whether a span
  attribute was present in a way no ClickHouse skip index could serve, so every
  tile scanned the whole table; those filters now lead with `mapContains`, which
  the trace schema's key index answers. On a staging trace table the LLM span
  predicate went from a 36 second planning stall to 7ms, and a two-key filter
  dropped from 1,306 granules to 3. One behaviour change comes with it: a span
  carrying `gen_ai.system` at all now counts as an LLM span, whatever the value.
  Tables with operator-created materialised columns for those attributes were
  never affected by the planning cost and trade that rewrite for index pruning;
  JSON attribute columns are unchanged (#3104).
- **Queries no longer stall in planning on ClickHouse 26.3 and later**:
  ClickHouse 26.3 turns on
  `allow_calculating_subcolumns_sizes_for_merge_tree_reading` by default, which
  makes PREWHERE planning fetch per-part sizes for every map key a query
  references — on SharedMergeTree that is one S3 GET per key and active part, it
  runs before a single row is read, and `max_execution_time` does not interrupt
  it, so a query touching many attribute keys (the LLM dashboard reads around 64)
  could spend minutes getting started. Queries now send that setting as `0`
  wherever the server supports it (#3102).

### 🐛 Bug Fixes

- **incident.io webhooks send a body incident.io accepts**: a webhook saved
  without a body was sent the generic `{"text": ...}` payload, which has neither
  of the two fields incident.io requires — so every delivery was rejected and no
  alert was ever raised. It now gets an incident.io payload carrying a
  deduplication key that is stable across a firing and its resolve, so
  incident.io closes the alert it opened, plus the alert id, status, condition
  and evaluation window in `metadata` for routing. The webhook body editor and
  its list of template variables are also available when incident.io is the
  selected service, not only for Generic, so the payload can be tailored to an
  alert source's configured fields (#3144, thanks @jordan-simonovski!).
- **`{{sourceQuery}}` reports the condition the alert evaluates**: the webhook
  template variable read only a chart's top-level `where`, so an alert defined
  by a per-series `aggCondition` — a common shape — rendered it empty. It now
  reports every part of the condition the alert query applies: a chart's `where`
  plus the `aggCondition` of the series the alert reads, and a saved search's
  `where` plus its pinned filters, truncated at 2000 characters. A chart's
  pinned filters are deliberately excluded, since a tile or inline alert does
  not apply them. Editing an alert off a `between` or `outside` comparator also
  clears the stored `thresholdMax` now, instead of leaving a bound that the
  alerts APIs would go on serving to advertise a range that no longer fires
  (#3068, thanks @jordan-simonovski!).
- **An alert's notification duration times the delivery alone**: the duration on
  an alert's evaluation list was timing everything the alert does once it decides
  to fire — building the message title and links, querying the log lines for the
  body, rendering the template, then delivering it — so the column read in
  seconds while the webhook underneath it answered in milliseconds, disagreeing
  with its own per-target breakdown over work that says nothing about how fast
  the target responded. It now times the delivery alone; evaluations already
  recorded keep their old figure and will read high (#3110, thanks
  @jordan-simonovski!).
- **An alert's example log lines come from the rows it counted**: the sample
  lines attached to a saved-search alert's notification were queried without the
  saved search's pinned filters, so they could show rows the alert never counted.
  The sample query now applies those filters too, so the lines in the
  notification come from the same row set that breached (#3106, thanks
  @Tyagiquamar!).
- **The default time range no longer goes stale in a long-lived tab**: the
  default search time range was resolved once when the app first loaded, so a
  browser tab left open for hours kept falling back to a window anchored to that
  original load. It is now resolved against the current time instead (#3087,
  thanks @Aryainguz!).
- **The Help menu stops sparkling on every deploy**: the "you haven't read the
  latest release notes" indicator compared your browser's last acknowledgement
  against `NEXT_PUBLIC_APP_VERSION`, so any deployment that stamps a build id
  into it — a git short SHA, a CI build number — nudged every user on every
  deploy whether a release had been published or not. It now keys on the newest
  release in the changelog and nudges only when that release is strictly newer
  than the one you have already acknowledged, so a rollback no longer re-nudges
  everyone either (#3042, thanks @jordan-simonovski!).
- **`/api/sources` responses stay stable for older sources**: a source whose
  stored `metadataMaterializedViews` carries no nested `_id` is now returned
  consistently from one request to the next, so tooling that reads the sources
  API no longer sees the same source come back looking different each time
  (#3099, thanks @pulpdrew!).
- **Metric tiles pass validation on the dashboards API**: a tile that aggregates
  a metric names its value with `metricName` and has no value expression to
  give, so `/api/v2/dashboards/validate` was turning away dashboards the editor
  itself writes and Terraform could not import them. Metric selects without a
  value expression are now accepted (#3143, thanks @jordan-simonovski!).
- **LLM dashboard scope filters stay clearable**: the session and user dropdowns
  were disabled whenever their list of distinct values was loading or had
  failed, leaving you looking at a scope you could see but could not remove —
  permanently, if the query kept failing. They now stay interactive whenever a
  value is applied (#3105).
- **Disabled sources no longer run queries on page load**: a source you have
  turned off is now excluded from the metadata and field autocomplete lookups
  and the dashboard filter-value lookups that fire as a page loads, so opening a
  page no longer issues source-settings queries — `SELECT name, value FROM
  system.settings` and the like — against sources that are switched off (#3107).
- **Row details open on columns whose names need quoting**: the side panel now
  quotes column identifiers when it builds the query behind a row, so opening a
  row whose columns are hyphenated, or whose aliases arrived backticked, works
  the way every other column already did (#3115, thanks @pulpdrew!).
- **A multi-line query stays visible when you click away from it**: multi-line
  SQL fields collapsed back to a single line whenever they lost focus, hiding
  everything past the first line until you clicked into them again — and
  focusing one opened it as a floating overlay that covered the content beneath
  it, which in a container sized to its own content could shrink the field to a
  sliver one character wide. Any field that allows multiple lines now simply
  sizes to its content whether focused or not, growing the layout rather than
  floating over it, up to 150px before it scrolls: the search WHERE, SELECT and
  ORDER BY fields, the chart editor's SQL fields and PromQL, with Lucene search
  fields growing up to four lines. The language switch beside the search bar
  stretches to match, and both languages now take their height from one shared
  table, so the bar no longer changes height when you switch between them
  (#3150, thanks @elizabetdev!).

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.38.0 → 2.39.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2390)
- `@hyperdx/app` 2.38.0 → 2.39.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2390)
- `@hyperdx/common-utils` 0.28.1 → 0.29.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/common-utils/CHANGELOG.md#0290)
- `@hyperdx/otel-collector` 2.38.0 → 2.39.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2390)

<!-- /hyperdx-package-list -->

## v2.38.0 — 2026-09-04

<!-- hyperdx-release-notes version=2.38.0 inputs=c2af4f77b513 -->

**LLM observability dashboard (beta)**

You can now see what your LLM calls cost, how many tokens they consume and how
long they take to respond, without changing a line of instrumentation: a new
beta dashboard at `/llm` reads the traces you have already ingested and
interprets them at query time. It understands the OTel GenAI semantic
conventions, OpenLLMetry, OpenInference and the Vercel AI SDK, and works
retroactively over telemetry collected long before this release. Sending
`Authorization: Bearer <token>` to the OTel ingest endpoint now works too —
previously the standard RFC 6750 form was turned away as unauthorised. The
chart editor's metric dropdown also stops quietly hiding metrics on large
metrics tables. If a Prometheus Connection's host carries a path or a query
string, read the breaking change below before you upgrade.

### 💥 Breaking Changes

- **PromQL proxying keeps a Connection host's path prefix**: an absolute
  Prometheus API path was joined to the host in a way that replaced the host's
  own path, so a VictoriaMetrics cluster `vmselect` URL such as
  `http://vmselect:8481/select/0/prometheus` was rewritten to
  `/api/v1/query_range` and rejected. The path is now kept and appended to. A
  host that carries a path never meant as a Prometheus API prefix — for example
  `http://prom:9090/graph` copied out of the Prometheus UI — used to work by
  accident and will now 404, so trim stray paths from your Connection hosts
  before upgrading; root-mounted hosts such as `http://prom:9090` are
  unaffected. Query parameters on the host are now only a fallback for a fixed
  set of real Prometheus API params (`query`, `time`, `start`, `end`, `step`,
  `match`/`match[]`, `limit`, `timeout`, `stats`), where a request value always
  wins outright; any other host key is left as-is, is never overridable by the
  request, and a non-Prometheus param sent by a direct API caller such as curl
  or Terraform is now dropped rather than forwarded. Trim stray query strings
  too if they weren't intended as Prometheus API params (#3047, thanks
  @milansanjeev!).

### ✨ New Features

- **GPU charts in the log and span side panel**: the Infrastructure section now
  charts GPU utilisation and GPU memory utilisation whenever `hw.gpu.*` metrics
  (the OTel hardware semantic conventions) exist for the correlated host or
  node. Every GPU on a host is drawn as its own series, grouped by `hw.id`, and
  utilisation is split per GPU engine by `hw.gpu.task` — general, encoder,
  decoder — so a node saturated on video encode is still visible; a missing task
  is reported as `general`. The section hides itself entirely when there are no
  GPU metrics and renders what it has when only one of the two is available.
  Switching the panel to a row on a different host no longer briefly shows the
  previous host's GPU charts while the new ones load. The Infrastructure tab
  also stops appearing for rows whose Kubernetes resource attribute is present
  but empty, such as `k8s.node.name: ""`, which used to open a tab that could
  render nothing (#2897, thanks @MikeShi42!).
- **Alert webhooks carry the alert's identity and condition**: Generic and
  incident.io webhook bodies gain template variables describing the alert
  itself — `{{alertId}}`, `{{status}}`, `{{alertType}}`, `{{comparator}}`,
  `{{threshold}}`, `{{value}}`, `{{groupKey}}`, `{{sourceQuery}}`, `{{teamId}}`
  and `{{note}}` — plus ISO-8601 `{{startTimeISO}}` and `{{endTimeISO}}`
  alongside the existing Unix-ms `{{startTime}}` and `{{endTime}}`. Your
  receiver can route, filter and dedupe on those fields instead of parsing the
  rendered message body. Existing templates are unaffected: every new variable
  is additive and renders empty when an alert doesn't carry it (#3057, thanks
  @jordan-simonovski!).
- **Inline chart alerts through the external API and MCP**: the `inline` alert
  source — an alert that carries its own chart config, with no saved search or
  dashboard tile behind it — can now be created, updated, listed and deleted
  through `/api/v2/alerts` and the MCP `clickstack_save_alert` /
  `clickstack_get_alert` tools, using the same tile-config dialect as v2
  dashboards. The same validation the app applies holds here: the display-type
  allowlist, metric formula validation, the formula source-kind gate, raw SQL
  template validation, and team-scoped source and connection ownership. Passing
  a `chartConfig` to a `tile` or `saved_search` alert is now rejected rather
  than silently dropped, and reading an inline alert whose config carries
  internal-only fields omits `chartConfig` instead of returning a lossy
  approximation (#3043).
- **Alerts carry their own display name and tags**: an alert now persists a
  `displayName` and `tags` of its own, so it can be named and labelled in its
  own right rather than being identified only by the saved search, dashboard
  tile or chart config it watches (#3063, thanks @pulpdrew!).
- **Filters can offer a static list of values**: a filter can now be given a
  fixed set of values to choose from, instead of the values always being
  discovered from your data. The static list is carried through the schemas and
  APIs as well as the app, and the filter renders as a picker over those values,
  so a filter defined this way survives a round trip through the API and is
  chosen from rather than typed into. You can create and edit one from the
  dashboard filter editor as well, rather than only through the API, and the MCP
  server understands static filters too, so an agent reading or writing a
  dashboard keeps them intact (#3017, #3020, #3022, #3060, thanks @pulpdrew!).
- **Dashboard filters built on Prometheus label values**: a dashboard filter can
  now take its values from a Prometheus label, so a dashboard of PromQL charts
  can be filtered by the labels its metrics actually carry. Such a filter also
  accepts a series filter (matcher), so its values come only from the series the
  matcher selects rather than every series that carries the label (#3053, #3080,
  thanks @pulpdrew!).
- **"Copy debug info" in the Help menu, and a `window.hdx` console handle**:
  when something looks wrong, you can now grab everything worth attaching to an
  issue in one action — the frontend and backend versions (they deploy
  separately, so they can differ), deployment mode, your user and team ids, the
  env-configurable feature flags that are on, the current URL, screen, viewport,
  OS and browser details, and the session id. The same summary is available from
  the browser console as `window.hdx.report()` (#3056).
- **PromQL series legends can follow your own template**: a PromQL chart now
  accepts a custom template for its series legends, so you can label each series
  the way you want instead of taking the default rendering of its labels
  (#3055, thanks @pulpdrew!).

### 🧪 Experimental

- **LLM observability dashboard, in beta**: a new dashboard at `/llm`, linked
  from the dashboards list, charts LLM traffic, token split (uncached, cached,
  cache-write, output and reasoning), estimated cost by model, latency and time
  to first token, and tool usage — plus per-session timelines with conversation
  views and side-by-side LLM span and log search. Costs come from a bundled
  price catalogue that accounts for cache-read discounts and cache-write
  premiums, and a cost attribute reported by your own instrumentation always
  wins over the estimate. Where an app emits several instrumentation dialects
  for the same call — opencode, for instance, emits both OpenInference and
  Vercel AI spans — one is elected as the authoritative reporter so the call is
  counted once. Being beta, the dashboard's charts and layout may still change;
  no flag or ingestion change is needed to try it (#2990).

### 🔧 Improvements

- **The webhook form lists every template variable it supports**: the form now
  shows the full set — including the enriched variables above and the new
  `{{thresholdMax}}`, the upper bound of a `between` or `outside` condition,
  which receivers needed to reconstruct the range that fired — each with a
  one-line description, so a webhook body can be written without leaving the
  form. `{{thresholdMax}}` renders empty for every other comparator (#3071).
- **A metric the catalogue has not listed can still be charted by name**: the
  chart editor's metric picker now says when a search matches nothing, instead
  of silently hiding the dropdown, and offers the name you typed as a selectable
  option — the catalogue only covers the most recent three days of the chart's
  time range, so a metric that had stopped reporting was previously impossible
  to chart by name. The truncation and load-failure notices also moved below the
  input and were shortened, so they no longer push the field out of alignment
  with the browse-metrics button beside it or wrap in the tile editor's column
  (#3054, thanks @teeohhem!).
- **PromQL label filters autocomplete as you write them**: the PromQL editor now
  suggests label filters as you type, so building a query no longer means
  recalling exactly how your metrics are labelled (#3072, thanks @pulpdrew!).
- **Prometheus label values can be scoped to a time range**: the Prometheus
  label values endpoint now accepts optional time bounds, so a lookup can be
  limited to the window you are querying rather than covering everything the
  source has seen (#3039, thanks @pulpdrew!).
- **Label lookups honour `match[]` series selectors**: the Prometheus labels and
  label values endpoints now evaluate `match[]` series selectors on ClickHouse
  TimeSeries connections, so a lookup can be narrowed to the series a selector
  picks out instead of returning everything the source carries (#3079, thanks
  @pulpdrew!).

### 🐛 Bug Fixes

- **Ingest accepts both Authorization header formats**: the OTel ingest endpoint
  in OpAMP-managed mode and the OTLP receiver in standalone mode
  (`OTLP_AUTH_TOKEN`) now accept `Bearer`, `bearer` and `BEARER` prefixed tokens
  as well as the bare token, so an SDK or client that follows RFC 6750 no longer
  has its telemetry rejected. Existing bare-token senders are unaffected
  (#3027).
- **Every metric name is selectable in the chart editor**: the metric dropdown
  used to sample the names it offered, so once a metrics table held more than
  3000 distinct names, metrics that existed and were actively reporting could be
  missing from the list with no warning and no way to search for them. Names are
  now listed in order and matched as you type, an exact match always appears
  first, and the dropdown tells you when the list is incomplete. The list also
  respects the chart's selected time range instead of always looking at the last
  24 hours (#2747, thanks @teeohhem!).
- **Multi-series metric charts sorted by an expression group-by render again**:
  a multi-series metric table grouped by an expression such as
  `ResourceAttributes['service.name']` failed with "Unknown expression or
  function identifier", because table tiles sort by their group-by text by
  default and that expression could not be resolved once the series were
  composed together. Sort expressions are now evaluated within each series, so
  these tiles chart as expected (#3013).
- **Grouped single-series histogram charts sort without erroring**: the same
  "Unknown expression or function identifier" failure hit a histogram chart
  sorted by a group-by column or expression, because the histogram query packs
  the group values into one array and the table's default sort still named the
  original columns. Matching sort items now address the packed array by
  position, so a grouped histogram table renders (#3045).
- **Y-axis tick labels keep their decimals on small values**: a time series
  chart whose values live under 1 — fractional gauges, ratios, sub-1 rates —
  labelled every axis tick `0`, even though the tooltip and legend showed the
  right value. A tick under 10 in magnitude now honours the chart's Number
  Format decimals, capped at two so the label still fits the axis, while ticks
  of 10 or more and a tick of exactly 0 stay integers as they were — so ordinary
  counts and the byte and percent tiles in the bundled dashboard templates look
  the same as before. The CLI's terminal charts get the same fix (#3030, thanks
  @arj22!).
- **Conditional colour rules stick on SQL and PromQL charts**: the conditional
  colour rules you set on a chart configured with raw SQL or with PromQL are now
  preserved in the chart's config instead of being dropped (#2940, thanks
  @espenloov!).
- **Duplicate PromQL labels no longer crash the filter picker**: a source that
  reported the same label name or label value twice took the PromQL label
  filter's Mantine control down with it. Labels and values are now de-duplicated
  before they reach the picker (#3083, thanks @pulpdrew!).
- **The pattern sample drawer shows service name and level reliably**: samples
  opened from a log pattern now consistently show the service that emitted the
  event and its severity level, instead of leaving those fields blank (#3062,
  thanks @pulpdrew!).
- **`{{sourceQuery}}` renders for chart-backed alerts, and Test Webhook fills
  every variable**: `{{sourceQuery}}` read only the saved search's filter, so an
  alert backed by a chart config — where the query lives on the alert or the
  tile — advertised a variable that never rendered; it now resolves the query
  from whichever config backs the alert, the builder `where` or the raw
  `sqlTemplate`. Test Webhook also sends a sample value for every variable
  rather than only the original seven, so a body such as
  `{"value": {{value}}}` is no longer sent as `{"value": }` and rejected,
  failing the test for a template that works on a real firing (#3071).
- **Dashboards saved through MCP keep their tile settings**: three long-standing
  problems on the external v2 dashboards path are fixed. A gauge tile saved
  through `clickstack_save_dashboard` with `isDelta: true` was persisted as a
  non-delta, because the flag was dropped converting MCP tiles to the internal
  shape; a tile config carrying an unrecognised `configType`, such as `promql`,
  was silently stored as a builder config and skipped the formula and
  number-select rules, and is now rejected outright; and validation errors on
  alert bodies no longer collapse to `Invalid input`, reporting the failing
  branch's own message instead (#3043).

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.37.0 → 2.38.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2380)
- `@hyperdx/app` 2.37.0 → 2.38.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2380)
- `@hyperdx/cli` 0.6.2 → 0.6.3 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/cli/CHANGELOG.md#063)
- `@hyperdx/common-utils` 0.28.0 → 0.28.1 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/common-utils/CHANGELOG.md#0281)
- `@hyperdx/otel-collector` 2.37.0 → 2.38.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2380)

<!-- /hyperdx-package-list -->

## v2.37.0 — 2026-08-28

<!-- hyperdx-release-notes version=2.37.0 inputs=27e3ad215675 -->

**Metrics explorer and in-app release notes**

You no longer have to know a metric's name to chart it: the chart editor gains a
metrics explorer that browses your metric namespace as a tree, searches every
name and description the source reports, and shows a metric's kind, unit,
reporting services and tag values before you commit to it. The Help menu's
"What's new" is rebuilt around these release notes, so each release's highlights
are readable in the app itself. Multi-webhook alerts are now honoured end to
end — every configured channel is notified, every target is shown on the alerts
pages, and delivery time is attributed to the target it went to — and session
replays no longer break when a recording contains a very large event.

### ✨ New Features

- **Metrics explorer in the chart editor**: a browse control beside the metric
  select opens a modal with a prefix hierarchy over your metric namespace
  (`system` → `cpu` → `utilization`) plus search across every metric name and
  description. Each row shows the metric's kind and description, and the detail
  pane gives the unit, reporting services and tag keys you can drill into,
  replacing a flat dropdown of thousands of names that only revealed that
  metadata after you had chosen. Names split on `.` when they have one and on
  `_` otherwise, decided per metric, so dotted OpenTelemetry names and
  underscore-style exporter names both nest sensibly. While browsing a metric's
  tags you can stage filters and group-bys as removable chips and apply them
  with the metric, and applying sets an aggregation suited to the kind — average
  for a gauge, sum for a counter, p95 for a histogram (#3000, thanks
  @MikeShi42!).
- **"What's new" lives in the app**: the Help menu's full-changelog modal is
  replaced by an inline section, a "View all releases" drawer, and a sparkle on
  the Help icon when the running version has not been acknowledged in this
  browser. Everything comes from the release notes themselves — headline and
  summary lead each release, breaking changes and new features are listed and
  badged apart, and the remaining sections are summarised as counts. The
  changelog is parsed at build time rather than shipped as a fetched asset
  (#2993, thanks @jordan-simonovski!).
- **Alerts that carry their own chart, without a saved search or dashboard
  tile**: a new `inline` alert source persists a chart config directly on the
  alert, so alerting on a query no longer means saving a search or building a
  tile first. Builder configs on log, trace and metric sources are supported
  alongside raw SQL on Line, Stacked Bar and Number displays (PromQL is
  rejected), inline alerts evaluate through the same path as tile alerts —
  group-by and multi-window behaviour included — and their notifications link
  to the chart explorer seeded with the alert's own config over the alerting
  window. This release lands the backend only; the creation and edit UI and
  external API v2 support follow separately (#3010).
- **Span links read both ways in the span detail**: the Overview panel now shows
  reverse span links — the spans that link to the one you are looking at — as
  well as the links the span declares itself, and resolves each link's details
  instead of leaving you with bare ids (#3011, thanks @karl-power!).
- **Dashboard variables are available to everyone**: the feature toggle that
  gated dashboard variables is gone, so every deployment gets variables — and
  the filter, Lucene and PromQL work below — without turning a flag on first
  (#3009, thanks @pulpdrew!).
- **Dashboard filter values persist per variable**: filter value state is now
  stored keyed by its variable, so a dashboard keeps the selections you made
  (#2963, thanks @pulpdrew!).
- **Exact-match Lucene variable references are distributed**: a Lucene search
  that matches a field exactly against a dashboard variable now expands across
  the variable's values (#2987, thanks @pulpdrew!).
- **Dashboard variables work in PromQL charts**: a PromQL query on a dashboard
  tile now has its variable references substituted before it runs, so PromQL
  charts respond to the dashboard's variables like the rest of your tiles, and
  the PromQL editor completes the variables available to it as you type. A
  variable used somewhere PromQL cannot take one is now called out with a
  warning instead of leaving you to work out why the chart is empty, and a
  preview shows the generated PromQL the chart will run (#2994, #2995, #2997,
  #2998, thanks @pulpdrew!).
- **Dashboard variables over the MCP server**: the MCP server now supports
  dashboard variables, so a dashboard an agent reads or writes keeps the
  variables it is built on (#2951, thanks @pulpdrew!).

### 🔧 Improvements

- **Notification duration is attributed to each target**: the figure was a
  single number covering the whole delivery, and because an alert's targets are
  notified concurrently the slowest one set it — so a multi-target alert gave
  you a number with no way to tell which webhook was responsible, or that the
  others were fine. Each dispatch is now timed on its own and aggregated per
  target across the evaluation, so the evaluation history's "Notification
  duration" cell expands in place to show each target's name, its summed
  duration, how many dispatches it took and how many of them failed. Evaluations
  recorded before this release keep showing their total with nothing to expand
  (#3003, thanks @jordan-simonovski!).
- **Alert actions are the same on both alerts surfaces, and an alert's source
  is legible**: the alerts page row menu now opens the alert editor directly, so
  changing a threshold no longer means navigating to the alert first, and a new
  filter narrows the list by what an alert watches — free-text search matches it
  too, so typing "tile" works without touching the dropdown. Each row's source
  icon gains a tooltip and accessible label naming it ("Saved search" /
  "Dashboard tile"). On the alert detail page, Edit, Delete and Terraform export
  move behind the same overflow menu the list uses instead of spreading four
  buttons across the header, the link to what the alert watches becomes an icon
  beside the alert's name, and the properties block keeps the creator and the
  created and updated timestamps in a dimmed line beneath the alert's settings
  rather than competing with them. Team settings tabs gain icons (#3015, thanks
  @jordan-simonovski!).
- **Every alerts-page row has the same trailing controls**: the Terraform
  import, source link and acknowledgement actions were each conditional, so no
  two rows lined up. The conditional actions move into an overflow menu that
  always renders — with a new "Delete alert" item alongside them — and the
  acknowledgement button gets a reserved slot, so its absence no longer shifts
  the row (#3002, thanks @jordan-simonovski!).
- **The alerts page stays responsive with a long list of alerts**: the list is
  virtualised, so only the rows on screen are rendered and scrolling no longer
  slows down on a team with hundreds of alerts (#3012, thanks @pulpdrew!).
- **API keys and MCP install snippets stay masked until revealed**: both now
  hide their secret behind a shared reveal-to-copy control, so you can open
  those pages without the key on screen (#2988).
- **Closing the dashboard filter editor confirms first**: you are asked before
  unsaved changes to a dashboard filter are discarded, so a stray click no
  longer loses the edits you were part-way through (#3005, thanks @pulpdrew!).
- **Better metric discovery over MCP**: the MCP server's metric discovery is
  improved, so an agent working with your metrics finds the right one more
  reliably (#2861, thanks @karl-power!).

### 🐛 Bug Fixes

- **Alerts reliably notify their configured channels**: configured channels were
  encoded as `@webhook-<id>` mention strings and appended after whatever you
  wrote in the alert message, so a body containing enough mentions consumed the
  entire per-event notification cap and the alert's own channel — the one target
  it was set up to notify — was silently never reached. Configured channels are
  now built directly, queued first, and exempt from a cap that only ever meant
  to bound ad hoc mentions. Mentions in the message body are unchanged, still
  capped, and still deduplicated against the configured channels, so naming one
  twice notifies it once (#2984, thanks @jordan-simonovski!).
- **The alerts pages show every notification target**: rows and the alert detail
  header only rendered the legacy singular channel, so an alert notifying three
  webhooks read as if it notified one, labelled a generic "Webhook" rather than
  the webhook's name. The detail page now names each target with its service
  icon, keeping the first two inline and collapsing the rest into a `+N more`
  tooltip, while rows show the icons with names on hover. The evaluation
  history's "Webhook Duration" column is renamed "Notification duration" with a
  tooltip, since the figure was always the wall time of a delivery that fans out
  to every target at once (#3001, thanks @jordan-simonovski!).
- **Session replays survive very large recorded events**: an rrweb event over
  the recorder's ~950KB chunk size is split into chunks that all share one
  timestamp, and the replay query ordered by timestamp alone, so ClickHouse
  could return them scrambled and the event — often the full DOM snapshot with
  all its inlined CSS — was silently dropped, leaving replays empty, unstyled or
  frozen mid-session. The stream is now ordered deterministically, chunks are
  reassembled by explicit index, and any event that still cannot be rebuilt is
  flagged in the player instead of swallowed. Existing recordings play back
  correctly without re-ingestion (#2956).
- **Gemini-backed MCP clients can connect again**: the quantile `level` field
  was advertised as a numeric enum, and Gemini's function declarations accept
  `enum` only alongside `type: "string"` — so a client forwarding tool schemas
  to the provider had its whole tool list rejected over this one field, with a
  generic "trouble connecting to the model provider" error that named neither
  the tool nor the property. `level` is now advertised as a string enum on
  `clickstack_timeseries`, `clickstack_table`, `clickstack_save_dashboard` and
  `clickstack_patch_dashboard`; numeric input is still accepted and
  out-of-set values are still rejected, and the external REST API's own contract
  is untouched (#2971, thanks @RIP21!).
- **Drilling down to Search carries the variable's value, not its name**:
  dashboard variables are now expanded before a drill-down opens the search
  page, so the search runs against the values you were looking at instead of the
  unresolved variable references (#3008, thanks @pulpdrew!).
- **A failed release-marker query says so**: when the query behind release
  markers fails — for example because a source's version expression references a
  column such as `ResourceAttributes` that the table does not have — you now get
  a distinct "couldn't load release markers" notification, instead of an empty
  chart indistinguishable from "no releases in this time range" (#3007, thanks
  @teeohhem!).

### 📦 Build / Packaging

- **`@hyperdx/common-utils` ships usable type declarations**: internal `@/*`
  path aliases no longer leak into the published `.d.ts` files, where they could
  not be resolved by consumers (#2969, thanks @pulpdrew!).

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.36.0 → 2.37.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2370)
- `@hyperdx/app` 2.36.0 → 2.37.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2370)
- `@hyperdx/common-utils` 0.27.0 → 0.28.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/common-utils/CHANGELOG.md#0280)
- `@hyperdx/hdx-eval` 0.3.2 → 0.3.3 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/hdx-eval/CHANGELOG.md#033)
- `@hyperdx/otel-collector` 2.36.0 → 2.37.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2370)

<!-- /hyperdx-package-list -->

## v2.36.0 — 2026-08-21

<!-- hyperdx-release-notes version=2.36.0 inputs=f975367d849a -->

Formulas are the headline of this release: any metric, log or trace chart can
now carry a derived series written as letter-ref arithmetic over its own series
(`A / (A + B) * 100`), authored in the chart editor and readable and writable
over the external API, MCP and the CLI. Alerts gained two long-standing
requests — up to ten notification webhooks per alert, and an Edit/Delete action
on the alert details page — and your personal API access key can finally be
rotated instead of being fixed for the life of the account. Operators get
per-signal ClickHouse table TTLs with optional reconciliation of existing
tables, a configurable exporter timeout, and an API that retries a MongoDB it
cannot reach at startup, behind a new `/ready` probe. Note the API logging
default change below before upgrading if you read query SQL out of your API
logs.

### 💥 Breaking Changes

- **The API's log level now defaults to `info`, and query SQL is no longer
  dumped to the console**: `BaseClickhouseClient` printed raw SQL on every
  ClickHouse query, unconditionally and outside the pino logger, flooding API
  logs with query spam. Query logging now goes through the pino logger at
  `debug`, and the API's default log level moves from `debug` to `info` — so
  set `HYPERDX_LOG_LEVEL=debug` if you relied on seeing query SQL or other
  debug output in production. Dev and CI env files pin their levels explicitly
  and are unaffected. An empty `HYPERDX_LOG_LEVEL` — what Compose passes when
  the variable is unset — now falls back to the default instead of making pino
  throw at startup. In the browser, query SQL still goes to devtools,
  pretty-printed as a readable multi-line block (#2679).

### ✨ New Features

- **Formulas on metric, log and trace charts**: time series, table and number
  charts gain an "Add Formula" row where you write a letter-ref arithmetic
  expression over the chart's series (`A` = series 1, `B` = series 2), with
  inline validation of malformed expressions and unknown references, a
  per-formula alias and number format, series letter badges, and a "Show input
  series" toggle to render the formula on its own or alongside its operands.
  Formulas and the "As Ratio" toggle are mutually exclusive, a missing operand
  counts as 0 while a zero or missing denominator renders a gap, and number
  tiles always show the formula rather than the first raw operand. Event-source
  formulas compile inline into the chart's single-scan SELECT, so there's no
  per-series query fan-out, and formulas persist on dashboard tiles and
  standalone charts (#2909, #2908, #2953).
- **Formulas over the external API, MCP and CLI**: external dashboards API v2
  and the MCP `save_dashboard` / `patch_dashboard` tools accept `formulas` and
  `showOperandSeries` on line, stacked bar, table and number builder tiles and
  round-trip them through GET/PUT. Expressions are validated on write — unknown
  series refs, malformed syntax, formulas combined with `asRatio`, several
  formulas on a number tile, and formulas on source kinds that can't carry them
  are all rejected with actionable errors. `query_tile` computes formula
  columns for metric and event tiles, the query-guide prompt documents the
  feature, and CLI-rendered tiles now hide operands exactly as the web does
  (#2952).
- **Alerts can notify up to 10 webhooks**: alert forms for saved searches and
  dashboard tiles let you add and remove notification channels inline, with
  webhooks the alert already uses greyed out in the other pickers since
  duplicates are rejected. The new `channels` field is available on the v2
  external API, the internal API and the MCP `clickstack_save_alert` tool, and
  the singular `channel` field still works unchanged. One caveat for API
  clients: an alert update is a full replace, not a merge, so fetch the alert
  and resend the complete `channels` array — an update carrying only `channel`
  reduces a multi-channel alert to that one webhook (#2846, #2848, #2845).
- **Edit and delete an alert from its details page**: an "Edit alert" action
  opens a modal for the alert's threshold, evaluation interval, schedule,
  group-by (saved-search alerts), notification webhook and note, and a Delete
  action removes the alert after confirmation and returns you to the alerts
  list. Alert API responses now include the notification channel's webhook id
  and the alert's name and message template, so edits round-trip those fields
  (#2931).
- **Rotate your personal API access key**: Team Settings → API & Agents gains a
  Rotate action for the personal access key — the bearer token behind external
  API v2 and the MCP server — which until now was generated once at account
  creation and could only be changed by deleting the user. Rotating revokes the
  previous key immediately, so update your MCP and AI agent configs, API
  clients, Terraform providers and CI scripts with the new one. Browser
  sessions are unaffected (#2926).
- **Per-signal ClickHouse table TTLs**: `HYPERDX_OTEL_EXPORTER_LOGS_TTL`,
  `..._TRACES_TTL`, `..._METRICS_TTL` and `..._SESSIONS_TTL` each fall back to
  the existing `HYPERDX_OTEL_EXPORTER_TABLES_TTL`, so you can keep logs and
  traces for six months while metrics age out at 30 days. Set
  `HYPERDX_OTEL_EXPORTER_RECONCILE_TABLE_TTL=true` and the migrate tool also
  applies the configured retention to tables that already exist, where
  previously a TTL change only reached newly-created tables. Reconciliation is
  off by default and deliberately conservative: extending a retention keeps
  data already on disk, shrinking one never triggers a bulk delete at startup,
  and compound policies (tiering, `RECOMPRESS`, `GROUP BY` rollups) and
  calendar-unit retentions are reported and left untouched (#2709).
- **The API survives a MongoDB that is unreachable at startup, and serves a
  readiness probe**: a failed initial connect was never retried, so the process
  kept listening while every Mongo-backed request timed out — `/health` still
  answered 200, Kubernetes kept the pod Ready indefinitely, and the resulting
  OpAMP 500s crash-looped collectors. The initial connection is now retried
  with capped exponential backoff until it succeeds, and both the API and OpAMP
  servers expose `GET /ready`, which returns 503 unless MongoDB is connected.
  Point your Kubernetes readiness probes at it; `/health` remains a pure
  liveness check (#2968).
- **Dashboard variables reach chart builder tiles**: variables are now
  substituted into builder tiles as well as raw SQL, a variable's value query
  can depend on other variables, and variables and macros nested inside macro
  arguments are expanded (#2901, #2923, #2937).
- **Dashboard variables over the external API**: dashboard variable properties
  are now carried by the external dashboards API, so a dashboard managed as
  code keeps its variables (#2944).

### 🔧 Improvements

- **"Convert to SQL" handles multi-series, ratio and formula metric charts**:
  the composed UNION ALL and pivot query is emitted as a macro-based raw-SQL
  template with a `$__sourceTable(<metricType>)` macro per series branch,
  instead of answering "cannot be auto-converted". Non-time-series metric
  charts remain unsupported, as before (#2908).
- **The ClickHouse exporter timeout is configurable**: set
  `HYPERDX_OTEL_EXPORTER_TIMEOUT` in either OpAMP-managed or standalone
  collector mode. The default is still 5 seconds (#2899).
- **Map attribute searches use ClickHouse's direct-read path more often**: the
  Map KV text-index rewrite now also applies to SQL predicates in the top-level
  `where` — the search box, saved searches and alerts — and to SQL
  `aggCondition`s copied into the WHERE clause, where previously only
  `sql`-type filter entries were rewritten (#2948).
- **Failed MCP tool calls show their error in the trace**: the span's
  `StatusMessage` is now populated, so you can read why a tool call failed
  without correlating logs (#2934).
- **Interface polish**: standalone charts now use the same bordered card
  treatment as dashboard tiles, with a header that stays pinned while a long
  list like "Top 20 Most Time Consuming Queries" scrolls underneath (Service
  Dashboards and the ClickHouse page are migrated); histogram charts, including
  Request Latency on the Services dashboard, use the categorical palette and
  shared tooltip instead of a hardcoded neon green fill; and JSON viewer keys
  are sorted alphabetically so wide Map columns are scannable (#2829, #2949,
  #2943).

### 🐛 Bug Fixes

- **Filter sidebar values no longer disappear behind a query proxy**: batched
  facet-value queries bound one query parameter per key, and with around 100
  keys that exceeded the ClickHouse web client's URL parameter budget, silently
  promoting the request to a multipart body that proxy gateways reject — every
  LowCardinality-column and map-attribute filter then vanished with no error.
  Keys are now inlined as escaped literals so the query rides the POST body
  with a constant parameter count. Also fixes an operator-precedence bug that
  applied the KV rollup time filter to only the last OR branch (#2932).
- **Dashboard filter selections survive complex expressions**: the filter
  parser shared with the search page now tracks parenthesis depth as well as
  quote depth, so a selection stored against an expression-based filter such as
  `if(SeverityText IN ('error', 'fatal'), 'Errors', 'Non-errors')` is parsed
  correctly instead of being dropped or split on a keyword nested inside the
  expression (#2950).
- **Multi-series metric charts can mix float and integer aggregations**: a
  chart combining, say, a histogram quantile with a histogram count failed with
  "No value columns found in result column metadata". Every series value is now
  normalised to Float64 so the merged column type is deterministic, rather than
  erroring with NO_COMMON_TYPE or producing a Variant column depending on the
  server's `use_variant_as_common_type` setting. All-numeric `Variant(...)`
  columns from raw-SQL charts are also classified as numeric now (#2916).
- **HAVING, ORDER BY and LIMIT apply to the whole multi-series chart**: they
  were leaking into each per-series branch, so an ORDER BY was applied per
  branch and then discarded by the join. They now reference the chart's output
  columns — operand aliases, formula names, the ratio column, group-by columns
  and the time bucket — so a HAVING like `"err rate" > 0.5` filters the joined
  rows and LIMIT/OFFSET paginate one consistent group set across every series
  (#2946).
- **MCP tool schemas validate against JSON Schema draft 2020-12**: the
  number-tile `colorRules` `between` rule declared its value as a tuple, which
  serialises to the draft-07 form, so `clickstack_save_dashboard` and
  `clickstack_patch_dashboard` failed validation — and clients that forward
  tool schemas straight to an LLM provider rejected the entire tool list,
  making the MCP server unusable. The wire format is unchanged, and a new test
  validates every tool's schema against the 2020-12 metaschema (#2925).
- **Alert markers line up with the data they were evaluated against**: firing
  and recovery markers are drawn at the start of the newest evaluated bucket,
  matching the evaluation history table and the plotted point, instead of at
  the evaluation time one bucket to the right (#2928).
- **Tile alerts on formula charts evaluate the formula**: the alert task
  dropped `formulas` and `showOperandSeries` when rebuilding the tile's chart
  config, so the threshold was compared against a raw operand (bytes, say)
  rather than the derived value. Grouped ratio tile alerts also honour
  `ratioMode` now, where `share_of_total` previously evaluated as `per_group`
  (#2909).
- **Surrounding Context filters work on non-OTel schemas**: the "Service"
  filter uses the source's `serviceNameExpression` instead of a hardcoded
  ResourceAttributes lookup, and quick event attribute filters let you toggle
  attributes from the current event to narrow the surrounding results (#2558).
- **The external dashboards API stops returning unusable aggregation
  parameters**: a `level` left over from a quantile aggregation, or a
  `valueExpression` left on a count, were ignored when rendering but rejected
  by the input schema — so a GET body could not be PUT back, and importing a
  dashboard into Terraform failed with "Level can only be used with quantile
  aggregation function" (#2945).
- **The check-alerts worker no longer hits `MongoExpiredSessionError`**:
  mongoose `autoIndex` is disabled in the worker (#2887).

### 📦 Build / Packaging

- **Session replay player upgraded to rrweb 2.1.1**: the replayer moves off
  `2.0.0-alpha.8` onto the stable release used by current `@hyperdx/browser`
  recorders, picking up several years of upstream fixes to style-sheet
  handling, the virtual DOM and adopted stylesheets. Replay fidelity was
  verified against sessions recorded with both older (`rrweb@1.1.3`) and
  current SDKs, so existing recordings keep playing back (#2954).

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.35.0 → 2.36.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2360)
- `@hyperdx/app` 2.35.0 → 2.36.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2360)
- `@hyperdx/cli` 0.6.1 → 0.6.2 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/cli/CHANGELOG.md#062)
- `@hyperdx/common-utils` 0.26.0 → 0.27.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/common-utils/CHANGELOG.md#0270)
- `@hyperdx/otel-collector` 2.35.0 → 2.36.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2360)

<!-- /hyperdx-package-list -->

## v2.35.0 — 2026-08-14

<!-- hyperdx-release-notes version=2.35.0 inputs=e0e56c56149f -->

The headline of this release is OIDC authentication for OTLP ingestion: the
standalone collector can now validate incoming OTLP requests against your
identity provider instead of a single long-lived shared secret. Alerts also gain
a per-window evaluation history you can read over the API, broken down by group
and surfacing the errors from windows that failed to evaluate, with an in-app
alert detail page available behind a feature flag. Dashboard filters pick up
variable and broadcast settings, dashboard variables now resolve inside raw SQL
tiles and the SQL editor autocompletes and validates them, and sources can now
name the expression that identifies a service's running release — which
dashboard tile charts can overlay as release markers. Terraform export changes
shape as well — import ids are now team-scoped and the provider floor has moved,
so read the breaking change below before you re-run an export.

### 💥 Breaking Changes

- **Terraform export emits team-scoped import ids**: exported resources now use
  `<team_id>/<resource_id>` as their import id, so you can import from a
  ClickStack deployment that backs more than one team. Each imported resource
  gains a `team` attribute, which the provider marks as forcing replacement —
  the generated file now tells you to keep it. The provider floor moves to
  `>= 3.25.0`, so raise your provider constraint and re-export before importing;
  an import file generated by an earlier release carries the old bare ids. In
  return, 3.25.0 drops server-only dashboard ids on import, so a generated
  dashboard config no longer churns tile ids — and the tile alerts attached to
  them — on every apply (#2898).

### ✨ New Features

- **Alert evaluation history over the API**: a new
  `GET /alerts/:id/evaluations` endpoint returns an alert's per-window
  evaluation history for a time range, clamped to the retention window, with a
  per-group breakdown for group-by alerts, evaluation analytics fields, and
  deduped errors for windows that ended in an ERROR state. Results are
  cursor-paginated and the cursor always advances, so paging through a history
  with gaps in it terminates (#2833).
- **OIDC bearer token authentication for the OTLP receiver**: the standalone
  collector can now authenticate OTLP requests against an OIDC provider's
  published JWKS rather than the static `OTLP_AUTH_TOKEN`. Set `OIDC_ISSUER_URL`
  and `OIDC_AUDIENCE` to validate incoming telemetry against short-lived tokens
  issued by your provider instead of distributing one shared secret to every
  sender. The existing static token still works if you prefer it (#2788).
- **Variable and broadcast settings on dashboard filters**: a dashboard filter
  can now be configured as a variable and given broadcast settings, giving you
  more control over how its value is applied across the dashboard (#2836).
- **Dashboard variables resolve in raw SQL tiles**: a tile you write in raw SQL
  now has the dashboard's variables substituted into its query, so hand-written
  SQL responds to the same variables as the rest of the dashboard (#2873).
- **Sources can point at your own service version field**: log and trace sources
  take an optional `serviceVersionExpression` identifying the running release of
  a service. It defaults to the OpenTelemetry `service.version` resource
  attribute, so if your release identifier lives somewhere else — a container
  image tag under GitOps, say — you can point the source at it instead of
  changing your instrumentation (#2893).
- **Release markers on dashboard tile charts**: tile charts can overlay a marker
  where each version of a service first appeared, so you can line a deployment
  up against the change it caused in the data. Markers only cover the data the
  tile is charting and are tinted to match their service's series colour, and
  they are suppressed on charts where they can't be tied to a visible line — so
  an aggregate line spanning many services isn't annotated with releases you
  can't attribute to it. Hovering a marker lists every release in its cluster
  with the service that shipped it, its version and the time, so a collapsed
  "N releases" cluster names them all and a chart with more series than the
  legend shows is still readable (#2894, #2895).
- **Summary metrics over the MCP server**: summary-kind metrics are now exposed
  through the MCP server, so an agent can query them alongside the metric kinds
  it already supports (#2855).
- **Validate a whole dashboard in one MCP call**: a new `clickstack_query_tiles`
  tool runs the queries behind many tiles at once — it takes a dashboard ID and
  an optional list of tile IDs, defaulting to every non-markdown tile — and
  returns a compact per-tile success or failure summary with row counts, errors
  and raw-SQL macro warnings, plus an aggregate count. A tile that fails to
  query is reported inline rather than failing the whole call, so an agent can
  check a dashboard it has just saved in one or two calls instead of one
  `clickstack_query_tile` call per tile (#2889).

### 🧪 Experimental

- **Alert detail page**: a new page at `/alerts/:id` charts an alert's query
  against its threshold, widens the evaluation-history strip, and adds a
  paginated stream of evaluation events — with a per-group breakdown for
  group-by alerts, evaluation analytics columns and cursor pagination scoped to
  the time range you pick. The alerts page history strip also renders errored
  windows with their per-window error details. Set
  `NEXT_PUBLIC_ENABLE_ALERT_DETAILS` to enable it; it is off by default (#2835).

### 🔧 Improvements

- **Failed alert evaluations are kept, not overwritten**: query errors, timeouts
  and webhook failures are now recorded per evaluation window instead of leaving
  only a latest-only snapshot, so you can see exactly which windows failed and
  why — with query timeouts called out separately and an actionable message
  attached. Retries against the same window collapse into a single row, a failed
  window is still retried and backfilled, and its error entry is cleared once
  the window recovers. Every history row also carries evaluation analytics such
  as query and webhook durations (#2834).
- **Multi-series metric charts run as a single query**: a metric chart with
  several series now runs one composed ClickHouse query instead of a query per
  series merged in the browser, ratio charts included, so a chart with many
  series renders with fewer round trips. "View SQL" on a multi-series metric
  chart now shows the whole query rather than just the first series. What the
  chart draws is unchanged — result shape, gaps and ratio semantics all stay as
  they were (#2859).
- **Variable-aware validation and autocomplete in the SQL editor**: the SQL
  editor now autocompletes dashboard variables and validates how they are used,
  so a mistyped or undefined variable is flagged as you write the query rather
  than when you run it (#2874).
- **Dashboard deletion asks for confirmation**: deleting a dashboard from its
  detail page now prompts you to confirm before the dashboard is removed,
  matching the safeguard you already get elsewhere in the app (#2851).
- **Password requirements are shown on the Join Team page**: accepting a team
  invite and setting your password now shows the same live policy checklist as
  the register page, so you no longer have to guess the length, casing, number
  and special-character rules. The checklist had also drifted from the server in
  two ways that could show all-green ticks for a password the server rejects —
  a broader special-character pattern than the backend accepts, and no sign of
  the 72-character maximum — so both sides now read a single shared policy
  module, and a rejected password reports the specific rules it failed instead
  of a generic "Password is invalid" (#2904).
- **MCP tools declare whether they read or write**: every tool the MCP server
  exposes now carries annotations, so a client can distinguish read-only query
  tools from the save, patch and delete tools that overwrite or remove
  resources — useful for agents that ask before taking a destructive action
  (#2838).
- **MCP steers agents to the builder query tools ahead of raw SQL**: agents were
  reaching for `clickstack_sql` for the single-source aggregations, top-N and
  time-series that `clickstack_table`, `clickstack_timeseries` and
  `clickstack_search` express more reliably — and raw SQL failed about twice as
  often. Raw SQL is now described as a last resort, the builder tools carry a
  reciprocal nudge to prefer them over SQL, and a server-level tool-selection
  policy is surfaced when a client connects rather than only through the opt-in
  `query_guide` prompt (#2840).
- **Agent-built dashboard tiles get an editable filter**: an agent writing a
  table, line, stacked bar, number, pie or bar tile is now steered to put the
  filter in the per-series `where` on each select item — the box the chart
  editor shows as "Where" — and the save and patch tools reject a tile-level
  `where`/`whereLanguage` on those types with a message pointing at the
  per-series field, since the editor never renders a tile-level filter for them
  and it would be invisible and uneditable. Search, heatmap and event pattern
  tiles keep their tile-level filter (#2870).
- **The CLI's README documents every command**: the `@hyperdx/cli` README now
  covers the full feature set and command reference — the TUI, `chart`, `query`,
  sources, connections, dashboards, auth, team and `upload-sourcemaps` — so npm
  and GitHub show everything the CLI can do. `hdx chart --help` no longer points
  at the removed `hdx stream` command (#2866).
- **The dead alert-silence endpoint is gone**: `GET /ext/silence-alert/:token`
  and its unused code path have been removed. The endpoint never silenced
  anything, so there is nothing to change on your side (#2906).

### 🐛 Bug Fixes

- **Numeric and `Bool` map field searches work unquoted**: an equality search
  against a map subscript such as `Measures.latency_ms:250` was escaped a second
  time, so ClickHouse read the whole expression as one identifier rather than a
  map lookup. Quoting the value used to work around this for numeric maps, and
  `Map(String, Bool)` columns failed either way — both now resolve correctly
  (#2841).
- **Lucene autocomplete is back**: suggestions in the Lucene search bar had
  stopped appearing, and now work again (#2902).
- **A removed team member's session no longer breaks every request**: a browser
  still holding a session cookie for a deleted user was answered
  `500 Something went wrong :(` on every route, public ones included, so that
  person could neither accept a fresh invite nor log themselves out. The stale
  session is now treated as logged out — protected routes answer 401 and the
  browser is sent back to the login page (#2863).
- **Source writes validate the connection they reference**: creating or updating
  a source now rejects a connection that is malformed, missing, or owned by
  another team, rather than saving a source that points at something it cannot
  query (#2801).
- **Literal percent sequences survive in legacy JSON URLs**: a shared link
  carrying an older-style JSON query parameter no longer loses literal percent
  sequences in its values, so the link opens with the query you saved (#2785).
- **Collector logs no longer arrive mangled**: collector output was forwarded by
  a background `tail` process writing to the same stdout as the OpAMP
  supervisor, with nothing keeping the two streams apart, so log lines were
  interleaving mid-line. The supervisor's native `passthrough_logs` now re-emits
  the collector's output through its own logger, so each line comes through
  intact (#2800).

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.34.0 → 2.35.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2350)
- `@hyperdx/app` 2.34.0 → 2.35.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2350)
- `@hyperdx/cli` 0.6.0 → 0.6.1 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/cli/CHANGELOG.md#061)
- `@hyperdx/common-utils` 0.25.0 → 0.26.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/common-utils/CHANGELOG.md#0260)
- `@hyperdx/hdx-eval` 0.3.1 → 0.3.2 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/hdx-eval/CHANGELOG.md#032)
- `@hyperdx/otel-collector` 2.34.0 → 2.35.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2350)

<!-- /hyperdx-package-list -->

## v2.34.0 — 2026-08-07

<!-- hyperdx-release-notes version=2.34.0 inputs=7f6d7242c74d -->

This release makes your HyperDX resources adoptable into infrastructure as code:
dashboards, saved searches and saved-search alerts gain an "Export to Terraform"
action, and Team Settings can download an import file covering the whole team.
Metrics sources can now point at a `series` table to accelerate metric queries, a
new `clickstack_emerging_signals` MCP tool tells an agent which log patterns are
newly emerging or have disappeared between two windows, and Prometheus-backed
connections gain an exemplar query endpoint. Search also got a round of
correctness fixes — `_` and `%` are literal characters again, every URL in a
query is escaped rather than just the first, and open or exclusive ranges no
longer fail outright. Time charts now cap high-cardinality tiles to a bounded
number of series with a load-all escape hatch — read the breaking change below
before upgrading a chart or an API client that relies on getting every series.

### 💥 Breaking Changes

- **Time charts cap high-cardinality series by default**: a tile grouped by a
  high-cardinality field no longer tries to draw every line — time charts now
  materialise and render a bounded number of series per tile, which keeps the
  browser responsive but means a chart that previously drew thousands of series
  now shows the top N. Escape hatches are built in: a "+N more" affordance in
  the hover and pinned tooltips, and a "load all series" action that lifts the
  cap for a chart. Tooltips also bound how many rows they render per frame, so a
  wide bucket can't mount thousands of popovers. Over the external dashboards
  API the per-tile series limit is a three-state value across tile types — omit
  it for the default cap, `0` for unlimited, or a positive N for the top N — so
  a client that relied on omitting the field to get every series should now send
  `0` (#2802).

### ✨ New Features

- **Export existing resources to Terraform**: dashboards, saved searches and
  saved-search alerts gain an "Export to Terraform" button showing a
  ready-to-paste `import {}` block plus collapsible provider setup, and a new
  "API & Agents" section in Team Settings downloads an import file covering
  dashboards, alerts, saved searches, sources, connections and webhooks. The
  export is import-only by design — resource configuration comes from
  `terraform plan -generate-config-out` reading through the ClickHouse provider,
  not from HyperDX. Dashboards carrying a tile the provider cannot represent, and
  PromQL sources, are reported as skipped rather than exported, and each listing
  caps at 1000 rows and tells you which types were capped so a large team knows
  its export is partial. Terraform addresses derive from resource ids rather than
  names, so renaming a resource and re-exporting won't produce a
  destroy-and-recreate plan (#2741).
- **Configure a `series` table to accelerate metrics**: metrics sources can now
  name a `series` table, giving metric queries a smaller table to resolve series
  from (#2763).
- **`clickstack_emerging_signals` MCP tool**: an agent can now diff mined log and
  event patterns between an earlier baseline window and the current one, surfacing
  which patterns are newly emerging and which have disappeared — a direct answer
  to "what changed?" during an incident (#2701).
- **Prometheus exemplar queries**: a new `/v1/prometheus/query_exemplars`
  endpoint proxies to Prometheus's native `/api/v1/query_exemplars` for
  Prometheus-backed connections, and answers with an empty success for
  ClickHouse-backed ones, where exemplars are read from the metric table instead.
  A wide dashboard range is narrowed to the supported exemplar window rather than
  rejected (#2806).
- **Replay a dashboard tile's query in Search**: log and trace tiles whose event
  query can be faithfully reconstructed gain a Replay search action, which opens
  a new Search tab with the tile's source, query, filters and the dashboard's
  time range preserved — so you can go from a spike on a dashboard to the events
  behind it without rebuilding the query by hand (#2648).

### 🔧 Improvements

- **"What's new" shows the cross-package release summary**: the in-app changelog
  now renders the release-level highlights from the root changelog instead of the
  app-only package changelog, so you see the whole release rather than just the
  frontend changes (#2737).
- **`seriesLimit` over the external API and MCP**: the top-N series cap on line
  and stacked bar tiles is now readable and settable through External API v2 and
  MCP, so a dashboard authored by an agent can carry the same series cap as one
  built in the UI (#2772).
- **The row side panel remembers your tab**: opening the next row keeps you on
  the tab you were working in — Column Values, say — instead of resetting to
  Overview, including when you pick a neighbouring row out of Surrounding
  Context. Navigations that target a specific tab (such as View Trace) still win,
  and a remembered tab a row doesn't offer falls back to that row's default
  (#2752).
- **"View Trace" is easier to spot in the log side panel**: the action is now a
  right-aligned outlined button with the trace source icon instead of subtle
  inline text in the dimmed metadata row. The first time you open a log that has
  a correlated trace, a one-time popover points you at the button; acknowledging
  it ("Got it") or clicking View Trace dismisses it for good on that browser
  (#2815).
- **Chart tooltips and legends behave better**: a new "Show All Series" button
  clears a focused series, tooltip action buttons no longer render behind the
  tooltip, the legend's "+N more" list is capped in height and scrolls, and chart
  hover tooltips no longer paint over the date range picker (#2822, #2803).
- **Percentile context in the heatmap tooltip**: hovering a heatmap cell now
  shows where that bucket sits in the distribution (#2789).
- **Only supported aggregations offered for histogram metrics**: the chart
  builder hides aggregation functions a Histogram metric can't use, so you no
  longer pick one and get an error back (#2793).
- **Prometheus proxy responses hardened and failures counted**: every proxied
  response is relabelled `application/json` and carries
  `X-Content-Type-Options: nosniff` — set before anything can return, so the
  proxy's own error bodies get it too — since a member-configured connection host
  otherwise returns untrusted content on your origin. Proxy failures now
  increment `prometheusQueryErrors`, counted on 5xx only so malformed PromQL
  doesn't read as a backend fault, where all four proxied endpoints previously
  reported zero errors; a client that navigates away mid-body no longer counts as
  a backend error either (#2806).
- **Theme refinements**: primary HyperDX buttons use the solid brand green rather
  than a subtle tinted fill, tab lists get a true 1px line with matching 1px
  hover borders on inactive tabs, code blocks use the dedicated code background
  token, and the segmented control's active indicator gains a border, small
  radius and its own background (#2814).
- **Clearer `SELECT *` error state on distributed tables**: the error is easier
  to act on and now also shows on expanded rows (#2771).

### 🐛 Bug Fixes

- **`_` and `%` in a search term are literal again**: search terms were
  interpolated straight into the ILIKE pattern, so ClickHouse read them as
  wildcards — `ServiceName:user_service` also matched `user-service` and
  `user.service`, and the negated `-ServiceName:user_service` dropped those same
  rows. Token-index lookups still receive the raw term (#2774).
- **Every URL in a search is escaped, not just the first**: a query naming two or
  more URLs left the later colons unescaped, so Lucene read them as field
  queries — `http://a.com http://b.com` compiled the second URL to
  `http ILIKE '%//b.com%'`, a predicate on a bare `http` identifier rather than a
  search of the log body (#2764).
- **Open, exclusive and non-numeric range bounds are honoured**:
  `Duration:[* TO 500]` compiled to `Duration BETWEEN '*' AND 500`, which
  ClickHouse rejects with `TYPE_MISMATCH`; exclusive and half-open ranges like
  `Duration:{100 TO 500}` were all serialised as an inclusive `BETWEEN`; and
  bounds parsed with `parseFloat` turned
  `Timestamp:[2024-01-01 TO 2024-06-01]` into `BETWEEN 2024 AND 2024`, matching
  nothing. The plain-English explanation of a search now marks excluded bounds
  too (#2779).
- **Timestamp columns carrying a timezone or type wrapper are detected**:
  `DateTime('UTC')` wasn't classified as a DateTime, so a source listing both a
  `Date` partition column and a `DateTime` column bucketed charts on the `Date`,
  collapsing a whole day into one bar at midnight. Time filters now also wrap
  bounds in `toDate()` for `Date32` and `Nullable(Date)` columns, which
  previously lost the entire start day (#2780).
- **Series limits rank by the plotted ratio**: a chart using the "ratio" series
  return type with a series limit ranked its top-N by the bare numerator, so a
  low-volume group with a high ratio could lose its slot to a high-volume group
  with a much lower one. Ranking now uses the same division the chart displays;
  non-ratio charts generate identical SQL to before (#2759).
- **Query results no longer lose rows**: when ClickHouse's streamed response
  headers spanned two chunks, the result rows that followed were dropped
  (#2766).
- **SQL expressions containing escaped quotes split correctly**: a
  backslash-escaped quote no longer causes an expression to be split in the wrong
  place (#2767).
- **Rate limits are keyed on the access key**: the external API and MCP limiters
  bucketed on the raw `Authorization` header value, and because any text is
  accepted before `Bearer `, varying that prefix handed each request a fresh
  quota. Limits now key on the access key itself, falling back to the client IP
  when a request carries no usable key (#2781).
- **Invitation revocation is scoped to your team**:
  `DELETE /team/invitation/:id` deleted by id alone, so any authenticated user
  who knew an id could revoke another team's pending invitation. Unknown or
  out-of-team ids now return 404. `Authorization` and `Cookie` headers are also
  redacted from API request logs (#2741).
- **Updating a missing alert or dashboard returns not-found**: updates against an
  id that doesn't exist now answer 404 rather than appearing to succeed, so an
  API client can tell a real write from a no-op (#2784, #2768).
- **Changing an alert's source clears stale references**: source-specific fields
  left behind by the previous source are cleared instead of pointing at
  something the new source doesn't have (#2783).
- **Searching a log attached to a trace works from the Traces view**: clicking
  "Search" on a log while viewing its trace raised a SQL error instead of running
  the search against the log's own source (#2825).
- **"View Trace" row lookups are bounded to a time window**: the side panel's
  lookup for the row behind a trace is now scoped to a time range instead of
  being left open-ended, so it resolves without scanning a large source end to
  end (#2816).
- **Search no longer defaults to an incompatible source**: the search page won't
  pre-select a source whose kind it can't search (#2769).
- **Metric tables are only auto-detected when the database changes**: table
  auto-detection no longer re-runs on unrelated edits to a metrics source, so the
  tables you picked stay picked (#2817).
- **Assorted polish**: relative timestamps abbreviate every unit, so lists no
  longer mix `5m ago` with `2 years ago` or render `3mo.s ago` (#2773), and long
  values in the JSON attributes viewer no longer paint over the key column
  (#2813).

<!-- hyperdx-package-list -->

### 📦 Package changelogs

- `@hyperdx/api` 2.33.0 → 2.34.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/api/CHANGELOG.md#2340)
- `@hyperdx/app` 2.33.0 → 2.34.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/app/CHANGELOG.md#2340)
- `@hyperdx/common-utils` 0.24.1 → 0.25.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/common-utils/CHANGELOG.md#0250)
- `@hyperdx/hdx-eval` 0.3.0 → 0.3.1 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/hdx-eval/CHANGELOG.md#031)
- `@hyperdx/otel-collector` 2.33.0 → 2.34.0 — [changelog](https://github.com/hyperdxio/hyperdx/blob/main/packages/otel-collector/CHANGELOG.md#2340)

<!-- /hyperdx-package-list -->

## v2.32.0 — 2026-07-27

<!-- hyperdx-release-notes version=2.32.0 inputs=backfill -->

This release makes traces easier to follow across service boundaries: the span
detail panel now surfaces OpenTelemetry span links, so you can hop straight into
a linked trace and step back through a breadcrumb trail without leaving the
panel. Search filters and autocomplete also got smarter about rollup tables,
routing queries through the best available rollup for faster results. Dashboards
pick up per-column colour rules on table tiles, a new Sessions and Memory
section in the Browser RUM dashboard, and a snap grid while you drag tiles
around. Operators sending webhooks to internal hosts should read the validation
change below before upgrading.

### 💥 Breaking Changes

- **Stricter, standardised webhook URL validation**: webhook destinations are
  now consistently checked against SSRF protections, so deliveries to private or
  reserved addresses are blocked by default. If you deliver webhooks to an
  internal host, add it to the new `WEBHOOK_HOSTNAME_ALLOWLIST` setting
  (comma-separated; a hostname entry also covers its subdomains, while IPv4/IPv6
  entries match exactly). The allowlist does not bypass protocol validation,
  Slack hostname validation, or the block on your configured ClickHouse and
  MongoDB hosts (#2672).

### ✨ New Features

- **OpenTelemetry span links in the trace view**: the span detail panel gains a
  "Span Links" section showing each link's trace state and attributes as chips,
  with an "Open trace" action that opens the linked trace in place and a
  breadcrumb trail you can step back through. Trace sources gain an optional
  `spanLinksValueExpression` field, auto-detected from the OTel `Links` column
  (#2463).
- **Per-column colours on dashboard table tiles**: set a static colour on any
  column of a builder table tile, or layer ordered conditional rules (for
  example `> 500` turns the cell red) — the table-cell counterpart of
  number-tile colouring. Colours use the existing palette tokens, so they reflow
  correctly across light and dark themes (#2517).
- **Sessions and Memory in the Browser RUM dashboard**: a Recent Sessions table
  lists client-side sessions with page views, errors, distinct traces, user,
  service and last-active time, and clicking a row drills through to Traces
  filtered to that session. New per-page JS heap tiles (median and p90 used
  heap, plus a Memory by Page table) come from `performance.memory.*` attributes
  on `documentLoad` spans — Chromium visitors only, and they need a Browser SDK
  build that emits those attributes (#2673).
- **"What's new" in the Help menu**: open the app's changelog, rendered as
  Markdown, without leaving HyperDX (#2684).

### 🧪 Experimental

- **Exponential histogram metrics**: quantiles can now be computed over
  exponential histograms, and these metrics appear in the metric name drop-down
  and are queryable through the MCP server. The UI is gated behind
  `NEXT_PUBLIC_ENABLE_EXPONENTIAL_HISTOGRAMS` (#2697, #2705, #2687).

### 🔧 Improvements

- **Filters and autocomplete route through the best rollup**: suggestion and
  filter queries now pick the most appropriate rollup table automatically, so
  autocomplete stays responsive on high-volume sources (#2643).
- **Clearer trace and span detail layout**: long attribute values with no break
  points now wrap fully in wrap mode instead of being clipped, long attribute
  keys wrap and are capped at half the row width so they can't squeeze out the
  value column, and a new toggle moves the span detail panel between the right
  side (default) and the bottom of the waterfall. Overview and Column Values
  content now aligns flush with the tab bar (#2693).
- **Easier-to-scan table tiles**: an always-on separator keeps a table tile's
  sticky header distinct as rows scroll underneath, and a new Alternate Row
  Background display setting (off by default) zebra-stripes wide tables. Both
  work in light and dark modes (#2519).
- **Snap grid while moving dashboard tiles**: dragging or resizing a tile now
  draws the grid behind the tiles and highlights the cells where the tile will
  actually land, including when the grid compacts it away from the cursor
  (#2715).
- **Detail drawers close when you click outside them**: on Search and Sessions,
  clicking outside the results table or session list dismisses the open drawer,
  while clicks inside the drawer, its nested popups and modals, or the results
  table keep it open (#2682).
- **Semantic colour variants across the UI**: `Text` gains `warning` and
  `success` variants and `Alert` gains `info`, `success`, `warning` and
  `danger`, backed by new scheme-aware subtle background tokens — lighter tints
  in light mode, deeper tints in dark. Text colours are tuned to meet WCAG AA
  (4.5:1) on those tints in both HyperDX and ClickStack themes (#2704).
- **MCP tool spans identify the calling client**: tool-invocation spans now
  carry the MCP client's name and version, making it easier to tell which
  assistant issued a query (#2700).

### 🐛 Bug Fixes

- **Multi-select search box clears after you pick a value**: the search input in
  virtualised multi-selects no longer keeps the previous term, so the next
  option you want isn't filtered out (#2676).
- **Codex CLI MCP install snippet corrected**: the setup instructions now use
  the current `codex mcp add --url … --bearer-token-env-var …` syntax (#2699).

## v2.31.0 — 2026-07-17

<!-- hyperdx-release-notes version=2.31.0 inputs=backfill -->

Charts are the headline of this release: clicking a point on any time chart now
pins its tooltip in place with drill-down actions built right in, and the
out-of-the-box Browser RUM dashboard has been rebuilt around Core Web Vitals
with colour-coded tiles and background sparklines. Ratio charts finally honour
Group By, so you can break an error rate down by tenant or service. There are
also two hardening fixes for alert webhooks and a fix for grouped alerts that
could get permanently stuck in the ALERT state.

### ✨ New Features

- **Pinned tooltips with inline drill-down on time charts**: hovering a chart
  shows a passive tooltip with per-series values and previous-period change;
  clicking pins it in place and reveals the drill-down actions inline — "View
  All Events" plus per-series Drill in, Copy name and Focus. On the search page,
  Focus now applies the series as a real search filter so the chart and the
  results list narrow together, and drill-downs open in a new tab so you keep
  your current view. Dismiss the pinned tooltip with the X, an outside click, or
  Escape (#2642, #2611).
- **Revamped Browser RUM dashboard**: the built-in dashboard is now organised
  into Core Web Vitals, Load Time, Traffic & Page Views, and Errors. Tiles are
  colour-coded by value — Core Web Vitals use Google's good / needs-improvement
  / poor thresholds, page load tiles use latency bands, and error tiles turn
  amber when any errors are present — with a legend tile documenting the
  thresholds. Every single-value tile also renders a faint background sparkline
  so you can see the metric's trend at a glance (#2671, #2675).
- **Switching from the query builder to SQL now carries your query across**: the
  current builder configuration is converted to SQL when you switch editors, and
  the selected source is preserved instead of being reset (#2634, #2666).

### 🔧 Improvements

- **Clearer selected source in the source picker**: the dropdown now marks the
  current source with a trailing check and a persistent highlight, and spaces
  options out for readability (#2651).

### 🐛 Bug Fixes

- **Group By now works on ratio charts**: a ratio chart with a Group By
  previously collapsed to a single line. Grouped ratios now render one series
  per group using share-of-total semantics — each group's contribution to the
  overall ratio, summing to the ungrouped value. Ratios whose two series
  resolved to the same column alias (for example filtered vs unfiltered
  `count(request)`) no longer fail with "Unable to compute ratio", and the
  chart-level Group By for metric sources now only offers fields valid across
  every series (#2538).
- **Grouped alerts no longer get stuck in the ALERT state**: history state now
  resets to OK once thresholds are no longer exceeded, so a grouped alert
  recovers instead of firing indefinitely (#2624).
- **Alert webhook delivery hardened**: webhook URLs targeting known-bad IP
  ranges are blocked, and redirects are no longer followed when delivering
  webhooks (#2593, #2668).
- **Side panel controls render correctly in the error state** (#2637).
- **No more duplicate ticks in the trace waterfall and minimap** (#2652).

### 📦 Build / Packaging

- **Recharts upgraded from 2.13 to 3.x**: chart event handling (zoom-brush
  selection, click drill-down) and tooltip pinning were reworked onto the
  Recharts 3 API, and the browser focus ring that Recharts 3 shows on click is
  suppressed. No action needed, but chart interactions have been touched broadly
  (#2610).

## v2.30.1 — 2026-07-13

<!-- hyperdx-release-notes version=2.30.1 inputs=backfill -->

This release is a small patch release for `@hyperdx/app`. The headline fix
resolves a bug where saving changes to an existing saved-search alert silently
did nothing; multi-select fields also gained support for freeform text entry,
and a Docker image build issue introduced by the recent TypeScript 6 upgrade has
been resolved.

### 🔧 Improvements

- **Freeform text in multi-select fields**: Multi-select inputs
  (`VirtualMultiSelect`) now accept freeform text entries in addition to the
  predefined options, making it easier to enter custom values that aren't in the
  list.

### 🐛 Bug Fixes

- **Fixed "Save Alert" doing nothing when editing an existing alert**: Editing a
  saved-search alert and clicking Save previously failed silently — the form
  rejected the alert's persisted `numConsecutiveWindows: null` value and looked
  up the alert id from an unregistered field. Saving edited alerts now works as
  expected.

### 📦 Build / Packaging

- **Fixed a Docker image build failure**: The recent TypeScript 6 upgrade added
  ambient CSS module declarations needed for the build, but the Dockerfiles
  didn't copy that file into the build stage, breaking `next build` inside the
  container. The app image now builds correctly again.

## v2.30.0 — 2026-07-10

<!-- hyperdx-release-notes version=2.30.0 inputs=backfill -->

This release is all about quieter alerting and faster trace reading. Alerts can
now require a condition to hold for several consecutive windows before they fire
— with a new `PENDING` state for alarms on their way there — and dashboard tiles
can overlay markers showing exactly when an alert fired and recovered. The trace
waterfall and the event side panel have both been redesigned: per-service span
colours and a minimap on one side, a single breadcrumb-navigated drawer instead
of a stack of layered panels on the other. External API v2 also grew full CRUD
for saved searches, webhooks, and sources, plus pagination on its list endpoints
— read the breaking changes below before upgrading a client that consumes those
lists.

### 💥 Breaking Changes

- **External API v2 list endpoints are now paginated and capped**:
  `/api/v2/alerts`, `/api/v2/saved-searches`, and `/api/v2/webhooks` accept
  `limit` (1–1000, default 1000) and `offset` (default 0), return a
  `meta: { total, limit, offset }` block alongside `data`, and sort by `_id` so
  paging is stable. Alerts and webhooks were previously unbounded, so a team
  with more than 1000 of either now sees only the first page unless the client
  reads the total and pages with `offset`. Every list response also sets an
  `X-Total-Count` header so truncation is detectable without parsing the body.
- **`DELETE /api/v2/alerts/:id` is no longer idempotent**: deleting an alert
  that does not exist now returns `404` instead of `200`, matching the
  documented contract. Alert `403`/`404` responses also return a JSON
  `{ message }` body instead of empty plaintext, and `PUT /api/v2/webhooks/:id`
  can now return `409` when the webhook's destination (`url`/`service`) was
  changed concurrently between read and write — re-read and retry.

### ✨ New Features

- **Consecutive-window alert conditions**: you can now require a condition to
  hold for N consecutive windows before an alert fires, which cuts out the flaky
  pages caused by a single noisy window. Alarms that will fire if the current
  trend continues report a new `PENDING` state, and the setting is configurable
  over the external API as well.
- **Event patterns as a first-class dashboard tile**: patterns can be created,
  edited, and saved as tiles with a dedicated "Pattern Expression" editor,
  supported across the UI, the MCP server, and External API v2.
- **Alert annotations on dashboard tiles**: enable "Show alert annotations" from
  the dashboard menu and every tile that has an alert draws a red vertical
  marker at the moment the alert fired and a green one when it recovered, so you
  can correlate alert events with the chart in one view. Labels float in
  reserved headroom above the marker line to stay clear of dense series and
  stacked bars. The overlay is off by default and its state lives in the URL
  (`?alertAnnotations=true`) rather than on the saved dashboard, backed by a new
  team-scoped `GET /api/alerts/:id/history` endpoint that returns only the state
  transitions inside the window you are viewing.
- **Redesigned event side panel**: logs, traces, and sessions now open in a
  single right-hand drawer with breadcrumb-stack navigation. Surrounding-context
  drilldowns, log → trace (via a new "View Trace" action), and session → event
  all navigate in place instead of stacking layered drawers.
- **Redesigned trace waterfall**: per-service span colours, a vertical service
  colour bar, child counts, durations rendered outside the bar with the span
  body on hover, and expand/collapse depth controls.
- **Trace minimap**: a minimap above the waterfall keeps the shape of the whole
  trace visible while you work inside part of it (#2552).
- **More control over bar and pie charts**: a new categorical bar chart display
  type, a custom ORDER BY input, and a configurable limit on the number of
  series.
- **Webhook retries with exponential backoff**: alert webhook deliveries are now
  retried rather than dropped when the receiving endpoint fails transiently.
- **Saved search, webhook, and source management over External API v2**: a new
  `/api/v2/saved-searches` router (list, get, create, update, delete —
  team-scoped, with `sourceId` ownership validation), full create/update/delete
  on `/api/v2/webhooks` (previously list-only), and create, read, update, and
  delete on the sources router, where granularity fields accept the same short
  format the API returns (e.g. `5m`, `15s`). Webhook `headers` and `queryParams`
  are write-only — accepted on create and update but never returned on read — so
  auth tokens do not leak, and pinned filters on saved searches are validated to
  confirm they will actually render as a sidebar facet rather than being stored
  and never shown.
- **Dashboard validation endpoint**: `POST /api/v2/dashboards/validate` lets you
  check a dashboard payload against the external v2 API before you save it.

### 🧪 Experimental

- **Opt-in Datadog receiver**: set `ENABLE_DATADOG_RECEIVER` and a Datadog Agent
  can ship traces, metrics, and logs to HyperDX. The contrib `datadogreceiver`
  is compiled into the collector binary and, when enabled, the OpAMP controller
  attaches it on `0.0.0.0:8126` to the traces, metrics, and logs pipelines. When
  collector authentication is enforced, the receiver validates the `DD-API-KEY`
  header against your team API keys (#2573).

### 🔧 Improvements

- **Service map can be coloured by latency, error rate, or throughput**: a new
  metric-mode toggle recolours the graph by the dimension you pick, with a
  legend explaining the sequential colour ramp and the fact that node size
  encodes throughput. The canvas and its controls now follow the app's
  light/dark colour scheme instead of being locked to dark, and the node popover
  is a raised surface with a service-name header, grouped sections, and
  severity-aware error colouring.
- **Leaner metrics schema**: the collector's metrics schema uses a more
  efficient primary key and better time pruning, so metric queries scan less
  data (#2545).
- **Dashboard tile polish**: surface-coloured tile cards with a border on a
  subtly muted page background, a modern dotted resize handle, and a compact,
  consistent header strip with a full-bleed separator. Tile actions are
  consolidated into a right-aligned kebab menu (with the alert bell) that sits
  after each chart's own controls.
- **Type arbitrary values into filter pills**: the value picker on an active
  filter pill now accepts free text, committed on Enter or blur, in addition to
  the suggested values — so you can filter on values that are not present in the
  sampled data.
- **Reset zoom on time-series charts**: a new button undoes a brush-zoom back to
  the pre-zoom time range.
- **MCP dashboard and source tools caught up with the UI**:
  `clickstack_save_dashboard` and `clickstack_patch_dashboard` accept an
  optional `backgroundChart` trend sparkline on builder number tiles (line or
  area, with an optional palette colour token; raw SQL number tiles do not
  support it), `clickstack_list_sources` and `clickstack_describe_source` return
  each source's Section label so agents see the same grouping as the source
  selector, and the tools now guide agents towards sensible tile sizes.
- **MCP tool errors are classified as user or server**: spans and the
  `hyperdx.mcp.tool.errors` counter carry an `error_category` attribute, so
  alerting rules can filter on `error_category=server` without noise from agent
  input mistakes. ClickHouse errors are classified automatically by inspecting
  the error type and walking the cause chain for TCP-level codes (#2570).
- **Richer API telemetry**: the OpAMP message-handler span is now a wide event
  carrying agent correlation and self-description context (instance UID,
  sequence number and gap, capability flags, service name and version, OS and
  host arch, health and last error, remote config apply status, config hash
  drift, request/response sizes, and more), and a new
  `hyperdx.opamp.remote_config_applications` counter tracks whether pushed
  configs actually applied. Client disconnects (`request.aborted` /
  `ECONNABORTED`) are now treated as operational, logged at debug and kept out
  of error tracking, and `hyperdx.api.errors` gains a bounded `error_type`
  dimension so aborts, oversized bodies, and malformed payloads are
  distinguishable.
- **Webhooks in use can no longer be deleted out from under alerts**: deleting a
  webhook that alerts still reference is blocked, with a prompt to reassign or
  remove those alerts first.

### 🐛 Bug Fixes

- **`INGESTION_API_KEY` is honoured in the all-in-one auth image**: the
  entrypoint reported an image name (`all-in-one`) that the config checks never
  matched, so the pre-shared ingestion key was silently ignored and the
  collector only accepted the team's UI-generated key. The auth and no-auth
  variants now report `all-in-one-auth` and `all-in-one-noauth`, letting demo
  and bootstrap stacks specify a known ingestion key up front.
- **Sources can be created and edited in Local App Mode**: saving a source
  returned HTTP 500 because the handler assumed a Mongoose `ObjectId` team id,
  where local mode injects a plain string.
- **"Add to Filters" works on values inside parsed JSON**: the
  `JSONExtractString(...)` expression the JSON viewer produces from a String
  column such as `Body` was mis-parsed as a dot-form Map sub-key and mangled
  into SQL that ClickHouse rejected (#2561).
- **Search filters no longer crash on empty attribute keys**: expanding a map
  attribute group such as `LogAttributes` that contained an empty key threw a
  Mantine "Accordion.Item component was rendered with invalid value" error and
  took out the panel. Those groups now render with an `(empty)` placeholder name
  (#2578).
- **Span bars keep their proportions when the waterfall is zoomed**: the minimum
  bar width was a percentage of the events area, which the zoom model widens, so
  very short spans grew as wide as multi-second ones. The floor is now a fixed
  pixel width, and sub-pixel spans remain clickable.
- **Table chart wrap mode**: long URLs and IDs break within their own column
  instead of overflowing into adjacent ones.
- **Dashboard tile titles no longer clip unpredictably**: titles use multi-line
  ellipsis truncation when a tile is resized small.
- **Time picker stays in sync with the URL**: the relative/absolute toggle was
  only seeded at mount and never re-synced, so switching live intervals via the
  URL left the picker in a mode that no longer matched the URL state.
- **Unsaved-changes prompt covers display and heatmap settings**: changing them
  and closing the tile editor now warns you instead of silently discarding the
  change.
- **Duplicate heatmap groups**: duplicate groups in heatmap query results are
  skipped.
- **Deep-linked sources scroll into view** on the team settings page.
- **Sessions source validation restored** after being inadvertently removed
  (#2568).
- **Primary button hover text colour applies again**: the theme set a
  non-existent Mantine variable, so hover text could fall through to an
  inherited page colour.
- **Left nav feedback control is hidden when the nav is collapsed**, where the
  thumbs up/down icons were not usable (#2566).

## v2.29.0 — 2026-06-30

<!-- hyperdx-release-notes version=2.29.0 inputs=backfill -->

This release is dominated by a major upgrade to the MCP server: every tool has
been renamed from `hyperdx_*` to `clickstack_*`, metrics are now a first-class
source with two new discovery tools, and agents can search dashboards, read a
single tile, and patch a dashboard without resubmitting the whole thing.
Dashboards got both faster and richer — tiles only query once they scroll into
view, and number tiles gained a background trend sparkline, ratio series, and
conditional colours. Elsewhere, data sources can be organised into sections, the
Service Map gained server-side filtering and latency percentiles, and there's a
new Browser RUM dashboard template. Read the breaking changes below before
upgrading: the MCP tool rename, a new unique index on user access keys, and a
change to how metric series are grouped all need attention.

### 💥 Breaking Changes

- **All MCP tools renamed from `hyperdx_*` to `clickstack_*`**: the MCP server
  itself is now named `clickstack`, and all 19 tools follow suit
  (`hyperdx_search` → `clickstack_search`, and so on). Any agent config, prompt,
  or automation that names tools explicitly needs updating (#2396).
- **Unique index added on user access keys**: API key authentication no longer
  does a full collection scan, but the new unique MongoDB index on
  `User.accessKey` will fail at startup if any existing users share a duplicate
  access key. Check for duplicates before upgrading (#2397).
- **Metric series grouping now distinguishes attribute scope**: Sum, Gauge and
  Histogram queries compute the attributes hash as
  `cityHash64(ScopeAttributes, ResourceAttributes, Attributes)` for both Map and
  JSON schemas. Two rows carrying the same logical key in different scopes (for
  example `host` on resource attributes for one emission and on span attributes
  for the next) now land in separate series instead of being collapsed into one.
  This only bites if a collector processor promotes attributes across scopes
  mid-stream.
- **Chart palette tokens renamed to hue names**: `chart-1` … `chart-10` are now
  `chart-blue`, `chart-orange` and so on, with the categorical palette unified
  across HyperDX and ClickStack. Existing dashboards are migrated automatically
  on read, write, import and render, so no action is needed for most users. One
  caveat: ClickStack dashboards saved with `chart-1` will flip from blue to
  green, because the migration uses HyperDX slot ordering — re-pick the hue from
  the (now hue-labelled) colour picker if that matters (#2362).
- **MCP dashboard tile names must be non-empty**: `clickstack_save_dashboard`
  now rejects `name: ""` with a validation error rather than silently persisting
  a blank title (#2343).

### ✨ New Features

- **First-class metric support in the MCP server**: two new tools —
  `clickstack_list_metrics` paginates the metric-name catalogue with kind,
  name-pattern and time-window filters, and `clickstack_describe_metric` returns
  a metric's kind, unit, description, attribute keys and sampled values.
  `clickstack_describe_source` is now metric-aware, and `clickstack_timeseries`
  / `clickstack_table` accept `metricType`, `metricName` and `isDelta` per
  select item plus `aggFn: "increase"` for counters. The old "use raw SQL for
  metric tiles" workaround is gone, replaced with a real discovery workflow.
  Summary and exponential histogram kinds are still out of scope.
- **MCP dashboard tools for granular edits**: `clickstack_get_dashboard_tile`,
  `clickstack_patch_dashboard` and `clickstack_search_dashboards` let an agent
  find a dashboard by name or tag, read one tile, and replace it without
  resubmitting the full dashboard (#2343).
- **One-click AI assistant setup**: a new "Connect your AI assistant" section on
  Team Settings → Integrations generates ready-to-paste MCP install snippets for
  Claude Code, Cursor, VS Code + Copilot, Codex CLI, or any MCP host — each
  carrying your personal access key, no hand-rolled JSON required (#2407).
- **Browser RUM dashboard template**: a new gallery template for browser
  sessions instrumented with the HyperDX Browser SDK (or any OTel browser
  instrumentation emitting `rum.sessionId`). Covers page-view/session/error
  KPIs, Core Web Vitals p75, page-load percentiles, traffic broken down by URL,
  browser, country and device size, and an errors section for JS exceptions and
  failing API calls. Enable the collector's `geoip` processor to populate the
  country tiles (#2413).
- **Richer number tiles**: number tiles can render a faint line or area
  sparkline behind the value showing its trend over the selected range (handy
  for SLO burn), support a second series via an "As Ratio" toggle for rendering
  rates as a single big number, and accept static colours plus ordered
  conditional colour rules. Colour, colour rules and the background chart are
  all authorable through the v2 REST dashboards API and the MCP dashboard tools
  as well as the in-product editor (#2428).
- **Row-click actions on dashboard table tiles**: table tiles can be configured
  with an external link opened by clicking a row. Actionable rows highlight on
  hover and reveal a trailing arrow icon with a tooltip naming the destination,
  and the icon supports all the usual browser behaviours (cmd-click,
  middle-click, right-click) (#2380).
- **Sections for data sources**: sources can carry an optional free-text Section
  label, set from the source settings form and returned by
  `GET /api/v2/sources`. The source selector groups by section and matches
  searches against the section name, so typing "billing" surfaces every source
  in the Billing section regardless of its name; the field autocompletes from
  sections already in use, and Manage Sources shows each source's section.
  Deployments that haven't adopted sections see no change (#2432, #2477, #2476).
- **Service Map: filtering, percentiles and focus**: the map now supports
  server-side Lucene/SQL filtering and a service multi-select with
  inbound/outbound neighbour expansion, shows p50/p95/p99 latency and throughput
  in node and edge tooltips, sizes nodes by total throughput, and offers a
  "Focus" action to scope the map to a service and its immediate dependencies
  (#2387).
- **Inline split detail in the trace panel**: inspect a span alongside the trace
  rather than losing your place (#2402).
- **Connections and team management in the external API**: `/api/v2/connections`
  supports list, get, create, update and delete with Bearer token authentication
  (passwords are write-only and never returned), and there's a new v2 endpoint
  for team management (#2452).
- **Editable filter pills**: clicking an active filter pill under the search bar
  opens a menu to copy the value, flip the filter between include and exclude,
  or switch to a different value of the same field — all without removing and
  re-adding the filter (#2455).
- **Choose the event pattern grouping column**: pick the column or SQL
  expression used to group event patterns, with the choice captured in a
  shareable URL (#2460).
- **Duplicate a series in the chart builder**: copy a series row in place to
  build a near-identical variant (avg and p95 of the same column, say) without
  re-entering every field (#2453).
- **Known Columns List setting for distributed tables**: declare the known
  columns for a distributed table on the source.
- **Fit the y-axis lower bound on time charts**: an option to scale the y-axis
  to the data instead of anchoring at zero (#2417).

### 🧪 Experimental

- **PromQL against an external Prometheus-compatible endpoint**: a connection
  can now be configured as a Prometheus endpoint from the UI, with a polish pass
  across the PromQL experience in the app. This path is gated on configuration —
  the standalone collector only declares the `prometheusremotewrite` exporter
  and `metrics/promql` pipeline when `CLICKHOUSE_PROMETHEUS_METRICS_ENDPOINT` is
  set, and the OpAMP-managed config only adds the exporter when PromQL is
  enabled. If you had the endpoint unset, the collector no longer emits failing
  remote-write attempts on every metrics batch (#2468).

### 🔧 Improvements

- **Dashboards load far fewer queries**: tiles now run their ClickHouse queries
  the first time they scroll into the viewport rather than all firing on page
  load, and keep their data afterwards. Large dashboards open dramatically
  faster (#2454).
- **Per-chart time series limits**: the top-N series cap for group-by time
  charts moved from a workspace-wide team setting to a per-chart control in the
  Display Settings drawer. It's disabled by default, only appears for builder
  line and bar charts, and its Generated SQL preview comes from the chart's own
  config. When a limit is set, chunked queries now pin the ranking to the newest
  chunk window, so adjacent time windows agree on the series set and the chart
  never renders more series than the limit (#2429, #2449).
- **More reliable MCP query execution**: ClickHouse safety settings now use
  `readonly=2` so `max_execution_time` is actually applied, the over-eager
  `max_result_rows` cap was removed (it tripped `SETTING_CONSTRAINT_VIOLATION`
  on constrained connections), and error hints now cover unknown identifiers,
  DateTime64 casts and constrained settings with actionable guidance.
  `describe_source` uses rollup tables for map-key discovery so it times out far
  less often, multi-word aliases are quoted correctly in `orderBy`, and
  `clickstack_search` gained a `denoise` option mirroring the web app's "Denoise
  Results" (#2427, #2439, #2433, #2426, #2451, #2418, #2371).
- **Number tiles fit their container**: the value auto-scales its font to the
  available width, so it no longer overflows narrow tiles or wastes space on
  wide ones, and an error boundary keeps one broken tile from taking down the
  dashboard (#2373).
- **Easier to trace a line in a busy chart**: the series nearest the cursor is
  thickened while the others fade back, and its tooltip row is bolded while the
  rest dim.
- **Alert templates get group-by context**: `{{attributes.*}}` template
  variables are now populated for tile and chart alerts from their group-by
  fields (#2466).
- **Faster source setup**: creating a Metrics source auto-fills the five
  metric-table dropdowns by matching table names in the selected database
  (preferring `otel_metrics_` prefixed names, never overwriting your choices),
  and the source picker gained a chip and kebab-menu layout. Search now suggests
  fields from the source (#2365, #2436).
- **Dashboard page uses the shared layout**: breadcrumbs, editable name, actions
  and metadata now live in one page header, with the query toolbar (WHERE, time
  range, granularity, Live, refresh, Run) pinned as the only sticky row so the
  chrome above scrolls away (#2364).
- **Run raw SQL chart queries with Cmd/Ctrl+Enter** from the SQL editor (#2458).
- **Optimistic favourites** — starring a dashboard or saved search updates
  immediately instead of waiting on the server (#2443).
- **Timeline view shows elapsed time and Generated SQL**, matching the other
  search views.
- **Password complexity is enforced on team invite acceptance**, not just at
  registration.
- **Deeper operational telemetry**: the API now emits standard availability and
  latency SLIs (`hyperdx.operation.requests`, `hyperdx.operation.duration_ms`,
  labelled by operation and outcome) for AI assistant generation, the ClickHouse
  proxy, and alert evaluation and its data fetch, plus new metrics and tracing
  for OpAMP message handling, the Prometheus proxy, alert notification delivery
  and MongoDB connection lifecycle. Traces across every auth path now carry
  consistent team, user and feature-flag context.

### 🐛 Bug Fixes

- **Expanding a row no longer crashes on numeric-looking map keys**: paths under
  a `Map(String, String)` column were rendered as array subscripts
  (`LogAttributes[2]`), which ClickHouse rejects. Map sub-keys now always render
  as string subscripts (#2357).
- **Filtering on timestamps and awkward column names works**: date column values
  in IN/NOT IN filters are wrapped in a type-matching parse expression, so
  including or excluding a timestamp no longer fails with "Cannot convert string
  … to type DateTime64", including for aliased and computed date columns. Filter
  keys containing special characters are also handled correctly, as are boolean
  values in the JSON viewer's filter actions.
- **Event Patterns respects select aliases**: filtering on a column the source
  only exposes under an alias (for example `ServiceName as service`) no longer
  fails with "Unknown expression or table expression identifier" (#2467).
- **Drawers stack correctly again**: the sticky page header no longer floats
  above drawer overlays, and clicking a row in a fullscreen search tile now
  opens its side panel above the modal instead of behind it (#2394).
- **Markdown dashboard tiles**: tiles with a minimal config (no resolved source)
  can be saved again, and they no longer break dashboard imports.
- **Number tile display settings behave**: opening Display Settings on a tile
  whose format is auto-detected from the datasource and clicking Apply no longer
  rewrites it to plain Number, and the background sparkline now drops `groupBy`
  so its trend matches the single aggregate value it sits behind.
- **Search filter UI fixes**: nested filter dropdowns no longer disappear when
  reopened, and excluded ("!=") pills use a soft red tint that's readable in the
  light theme (#2421, #2478).
- **Source form dropdowns are usable**: the database, table and connection
  dropdowns in the source setup modal render in a portal so the full list is
  visible and scrollable, and the source select right-hand menu has a sane
  height (#2411, #2419).
- **Parametric aggregate function arguments are inlined** rather than passed as
  query parameters, which ClickHouse rejects (#2474).
- **Runtime environment variable injection works in published images** again
  (#2322).
- **Assorted fixes**: deleting a dashboard now returns you to the dashboard list
  (#2444), log detail Timestamp fields render in your local timezone rather than
  raw UTC, table content no longer overlaps sticky headers, chart error states
  are consistent across chart types (#2404), and nested subdocuments such as
  `metadataMVs` can be deleted again.

### 📦 Build / Packaging

- **OTel Collector base bumped to v0.155.0**: two hops from contrib v0.149.0
  (core 1.55.0) up through v0.154.0 to v0.155.0 (core 1.61.0). No config changes
  are required — upstream breaking changes across those versions were reviewed
  against every component HyperDX ships and are all backward-compatible aliases,
  explicit-config no-ops, or in unused components.
- **`http-proxy-middleware` upgraded to v4**, replacing the unmaintained
  `http-proxy` with `httpxy`.
