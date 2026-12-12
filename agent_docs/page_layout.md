# Page layout and headers

ClickStack app pages share a sticky top header bar and a scrollable content
region below it. Use the shared layout primitives so titles, controls, and
spacing stay consistent across Search, list pages, and tool pages (Service Map,
Kubernetes, Chart Explorer).

## Components

| Component    | Path                                         | Use when                                                                          |
| ------------ | -------------------------------------------- | --------------------------------------------------------------------------------- |
| `PageHeader` | `packages/app/src/components/PageHeader.tsx` | You only need the header bar (page already has its own content wrapper).          |
| `PageLayout` | `packages/app/src/components/PageLayout.tsx` | You want header + flex content column in one wrapper (recommended for new pages). |

Both live next to `withAppNav` in `packages/app/src/layout.tsx`, which wraps
pages with the left nav and scroll container.

## PageHeader API

```tsx
<PageHeader title="Alerts" />

<PageHeader
  breadcrumbs={<Anchor href="/dashboards/list">Dashboards</Anchor>}
  title="Kubernetes"
  toolbar={
    <>
      <SourceSelectControlled ... />
      <TimePicker ... />
    </>
  }
/>

<PageHeader>
  {/* Custom title row, e.g. editable team name on Team settings */}
</PageHeader>
```

| Prop          | Purpose                                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `title`       | Page name. A string renders as the shared 16px / 600 heading. Pass a node for an editable name. Always set this, including when the page has query controls. |
| `badge`       | Sits immediately after the name. Beta badges go here.                                                                                                        |
| `breadcrumbs` | Parent crumbs on the name row, before the title. The current page is `title`, not the last crumb.                                                            |
| `leading`     | Extra identity content after the badge (a link, a status). Query controls do not go here.                                                                    |
| `actions`     | Page actions on the right of the name row (New, Import, settings).                                                                                           |
| `toolbar`     | Second row for query controls: source, filters, time range, Run, sampling.                                                                                   |
| `children`    | Full custom header when slots are not enough (Team settings).                                                                                                |
| `growing`     | Opt in to block padding that only shows once the header outgrows `min-height`. Sessions uses this for its multi-line search; title-only pages omit it.       |

Header styling is defined in `PageHeader.module.scss`: sticky top, bottom
border, horizontal padding `var(--mantine-spacing-sm)` (same as Search
`px="sm"`). The name row is 40px tall. A header with `toolbar` stacks that row
under the name. Pass `growing` when a custom header can outgrow that height
(Sessions' multi-line search) so block padding appears only once the row is
taller than the bar.

## PageLayout API

```tsx
<PageLayout
  data-testid="service-map-page"
  title="Service map"
  badge={<Badge size="sm" text="Beta" state="info" />}
  toolbar={sourceAndTime}
  fillViewport
  content={<ServiceMap ... />}
/>
```

| Prop                                                                         | Purpose                                                                       |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `title`, `badge`, `leading`, `actions`, `breadcrumbs`, `toolbar`, `children` | Forwarded to `PageHeader` (same rules as above).                              |
| `header`                                                                     | Replace the default `PageHeader` entirely.                                    |
| `content`                                                                    | Main page body below the header (required).                                   |
| `fillViewport`                                                               | Set `height: 100vh` on the page root for full-height canvases (maps, charts). |
| `contentClassName`                                                           | Extra class on the content region (e.g. padding).                             |

## When to use which pattern

### List / settings pages (Alerts, Dashboards, Saved Searches, Team)

- Use `PageHeader` at the top of the page.
- Put filters, tables, and tabs in a `Container` below the header (see
  `AlertsPage.tsx`, `DashboardsListPage.tsx`).
- Simple title-only pages: `<PageHeader title="Dashboards" />` — **only** when
  the header row has **no** inputs.

### Tool / canvas pages (Service Map, Kubernetes, Clickhouse, Chart Explorer)

- Prefer `PageLayout` with `fillViewport` when the main UI should fill remaining
  height.
- Every page has one name, in `title`, at 16px / weight 600. A Beta badge goes
  in `badge`, immediately after the name. See
  [`beta_features.md`](beta_features.md).
- **Query controls** (selectors, sliders, search, time range, Run) go in
  `toolbar`, the second row of the same sticky header. Page actions (New,
  Import) stay in `actions` on the name row.
- **Parent crumbs** go in `breadcrumbs` on the name row, before the title. The
  current page is `title`, not the last crumb (see
  `KubernetesDashboardPage.tsx`). Do **not** repeat the same label as both
  `title` and a crumb.

### Search and Chart Explorer (complex query chrome)

These pages use bespoke multi-row toolbars instead of a single title row. That
is intentional until those flows are redesigned. Do not force a `title` on them;
if you add a header row, use `PageHeader` `children` or a dedicated toolbar
component, not ad-hoc `Text size="xl"` in the body.

### Client Sessions (query + list)

Sessions keeps a **single-row** query toolbar (source, where filter, time range,
Run). Put the full toolbar in a custom `PageHeader` via `PageLayout` `header` —
do not split controls across `title` / `leading` / `actions` / `content`.

## Do / don't

```tsx
// ❌ Ad-hoc title in page body
<Group justify="space-between">
  <Text size="xl">Service Map</Text>
  <TimePicker ... />
</Group>

// ✅ Tool page: name row, then query controls in `toolbar`
<PageLayout
  breadcrumbs={<Anchor href="/dashboards/list">Dashboards</Anchor>}
  title="Kubernetes"
  toolbar={
    <>
      <SourceSelect ... />
      <TimePicker ... />
    </>
  }
  content={<>...</>}
/>

// ❌ Title + breadcrumbs repeating the same page name
<PageLayout title="Kubernetes" breadcrumbs={<Breadcrumbs>… Kubernetes</Breadcrumbs>} />

// ❌ Maturity badge on the nav item. See beta_features.md.
<AppNavLink label="Service map" isBeta />

// ✅ List page: badge immediately after the title
<PageHeader
  title="AI notebooks"
  badge={<Badge size="sm" text="Beta" state="info" />}
/>

// ❌ Duplicate padding wrapper around the whole page including title
<Box p="sm">
  <Text size="xl">Alerts</Text>
  ...
</Box>

// ✅ Header outside padded content
<PageHeader title="Alerts" />
<Container py="lg">...</Container>
```

## Migrating an existing page

1. Replace `Text size="xl"` title + `Group justify="space-between"` with
   `PageLayout` or `PageHeader` slots.
2. Put the page name in `title` and a Beta badge in `badge`.
3. Move time range, source pickers, and Run to `toolbar`. Move New / Import /
   settings to `actions`.
4. Pass **`breadcrumbs`** only for parent pages. The current page is `title`.
5. Keep `data-testid` on `PageLayout` / page root for E2E tests.
6. Run affected Playwright tests (`packages/app/tests/e2e/`).

## Pages using PageHeader / PageLayout today

- Alerts, Dashboards, Saved searches — `PageHeader` with `title` (and `badge`
  where the page is beta)
- Team — custom `PageHeader` `children` (editable name)
- Service map — `PageLayout` with `title`, `badge`, and `toolbar`
- Kubernetes, ClickHouse, LLM — `PageLayout` with parent `breadcrumbs`, `title`,
  and `toolbar`
- Dashboard — `PageHeader` with parent `breadcrumbs`, editable `title`, and a
  sticky query row
- Client Sessions — `PageLayout` with custom `PageHeader` containing the full
  single-row query toolbar

## Compact viewports

A viewport under 900px is compact. `useCompactViewport`
(`packages/app/src/components/CompactViewport/useCompactViewport.ts`) is the
cutoff, and the nav collapses on the same width. Pages that switch layout use
this hook.

A page that is a side panel plus a main pane uses `ResponsiveSidePanel`
(`packages/app/src/components/CompactViewport/ResponsiveSidePanel.tsx`):

- Wide: the panel sits beside the main pane.
- Compact: the main pane uses the full width. The panel opens in a drawer and
  does not take horizontal space. Pass a `title`; the drawer has no default. The
  panel stays unmounted until the first open, then stays mounted so closing the
  drawer does not drop its state.

The caller owns whether the panel is open. Keep that state separate from any
desktop collapse preference stored in localStorage. A phone session that wrote
the desktop preference would hide the panel the next time the same browser
opened the page on a desktop.

Give the main pane `flex: 1` and `min-height: 0` inside a full-height column, so
it keeps the space under the toolbar and scrolls inside itself. A hard
`min-width` on the panel inside `overflow: hidden` clips the main pane on a
phone.

Search is the first page on this pattern. Other side-panel pages should adopt it
the same way instead of a one-off media query.

## Knip

`packages/app` Knip entry roots are `pages/`, `scripts/`, and e2e tests. After
you add or move a `PageLayout` import, run `yarn knip` from the repo root (or
`yarn knip` in `packages/app` if configured) so new consumers stay wired.
