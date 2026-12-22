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

{/* Sticky bar has inputs: no `title` — pass breadcrumbs into the header */}
<PageHeader
  breadcrumbs={<Breadcrumbs>...</Breadcrumbs>}
  leading={<SourceSelectControlled ... />}
  actions={<TimePicker ... />}
/>

<PageHeader>
  {/* Custom title row, e.g. editable team name on Team settings */}
</PageHeader>
```

| Prop          | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`       | Plain page title (`<h1>`). **Use only when the sticky bar has no inputs** (list/settings pages). If the bar has pickers, search, sliders, or Run, omit `title` and use **`breadcrumbs`** (or rely on nav + document title only).                                                                                                                                                                                                               |
| `breadcrumbs` | Location trail **inside the sticky header**, rendered above the toolbar when `leading` / `actions` are set. Use Mantine `Breadcrumbs` (e.g. `Dashboards` → current page). Do not duplicate the same text as `title`.                                                                                                                                                                                                                           |
| `leading`     | Left cluster: source picker, badges, or other controls. When inputs are present, **do not** pair with `title` for the same page name.                                                                                                                                                                                                                                                                                                          |
| `actions`     | Right-aligned cluster: resource-level actions on detail/list pages (info, favorite, tags, overflow, primary CTA), or global controls on single-row tool pages without a `stickyRow`.                                                                                                                                                                                                                                                           |
| `children`    | Full custom header when slots are not enough. Do not combine with `title` / `leading` / `actions` / `breadcrumbs` unless you use the breadcrumbs-only branch.                                                                                                                                                                                                                                                                                  |
| `stickyRow`   | Optional second row pinned below the chrome for query/data controls (e.g. Dashboard query toolbar, time picker + refresh). Pass via `PageLayout`'s `header={<PageHeader ... stickyRow={...} />}` prop (not directly on `PageLayout`). `.stickyRow` is a block container, so wrap multiple controls in `<Group gap="xs" wrap="nowrap">` (add `justify="flex-end"` when the row only has right-aligned controls like a time picker and refresh). |
| `growing`     | Opt in to block padding that only shows once the toolbar outgrows `min-height`. Sessions uses this for its multi-line search; title-only pages omit it.                                                                                                                                                                                                                                                                                        |

Header styling is defined in `PageHeader.module.scss`: sticky top, bottom
border, horizontal padding `var(--mantine-spacing-sm)` (same as Search
`px="sm"`). Single-row headers keep `min-height: 60px`; stacked header
(breadcrumbs + toolbar) grows with content. Pass `growing` when the toolbar can
outgrow that min-height (Sessions' multi-line search) so block padding appears
only once the row is taller than the bar.

## PageLayout API

```tsx
<PageLayout
  data-testid="service-map-page"
  breadcrumbs={<Breadcrumbs>...</Breadcrumbs>}
  leading={sourceSelect}
  actions={headerActions}
  fillViewport
  content={<ServiceMap ... />}
/>
```

| Prop                                                     | Purpose                                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `title`, `leading`, `actions`, `breadcrumbs`, `children` | Forwarded to `PageHeader` (same rules as above).                              |
| `header`                                                 | Replace the default `PageHeader` entirely.                                    |
| `content`                                                | Main page body below the header (required).                                   |
| `fillViewport`                                           | Set `height: 100vh` on the page root for full-height canvases (maps, charts). |
| `contentClassName`                                       | Extra class on the content region (e.g. padding).                             |

## When to use which pattern

### List / settings pages (Alerts, Dashboards, Saved Searches, Team)

- Use `PageHeader` at the top of the page.
- Put filters, tables, and tabs in a `Container` below the header (see
  `AlertsPage.tsx`, `DashboardsListPage.tsx`).
- Simple title-only pages: `<PageHeader title="Dashboards" />` — **only** when
  the header row has **no** inputs.
- **Creating new resources ("New `<resource>`"):** put a single primary CTA on
  the far right of `actions` (`Button variant="primary"` with
  `leftSection={<IconPlus size={16} />}` and sentence-case label, e.g.
  `New dashboard`, `New notebook`).
  - When there is only one creation mode, the button triggers it directly.
  - When there are multiple creation modes (e.g. Saved / Temporary / Generate
    with AI on Dashboards, or Shared / Private on AI notebooks), use a
    `Menu position="bottom-end" withinPortal` with
    `rightSection={<IconChevronDown size={14} />}` on the button instead of
    putting multiple `New …` buttons side by side. Each `Menu.Item` has a `14px`
    `leftSection` icon, a sentence-case title, and a short dimmed
    `Text size="xs"` description underneath.
  - Place secondary utilities (Import, settings) to the left of the primary CTA.

### Tool / canvas pages (Service Map, Kubernetes, Clickhouse, Chart Explorer)

- Prefer `PageLayout` with `fillViewport` when the main UI should fill remaining
  height.
- Put **global** controls in `stickyRow` on two-row dashboard/template pages (or
  in `actions` on single-row tool pages like Service Map that have no
  `stickyRow`) — not inside the canvas.
  - A template dashboard with a where/SQL input uses two explicit rows inside
    `stickyRow` (the breadcrumb row above makes three). The rows are set by the
    markup, not by `wrap`.
    - **Picker row:** context pickers on the left in a `Group` (`wrap="nowrap"`
      for 1–2 pickers; `wrap="wrap"` for 3+ pickers so they do not overflow).
      Page-scoped filter actions such as Edit filters sit on the right of this
      row (`justify="space-between"`), not in Row 1 `actions`. This is the
      default. It is an exception on dashboard detail pages: there the controls
      row has five or more controls, so Edit filters sits on its left, next to
      the time picker and Run.
    - **Query row:** the SQL/where input on the left, where it grows to fill the
      row. `TimePicker`, refresh, and `Run`/`Search` stay together on the right
      in a `wrap="nowrap"` `Group`. Always set `align="flex-start"` on any row
      containing `SearchWhereInput` so sibling controls stay top-aligned when
      the input wraps to multiple lines. The query row itself uses `wrap="wrap"`
      only as an overflow fallback: on narrow content widths the input drops to
      its own line above the time/Run group, which moves as one unit so the
      primary button never sits alone on a row.
    - **When `SearchWhereInput` gets its own row:** if a toolbar has
      `SearchWhereInput` alongside 3+ sibling controls (e.g. `TimePicker`,
      granularity, `Live`, refresh, `Edit filters`, `Run` on a dashboard detail
      page), sharing one row squeezes the input down to its minimum width. Give
      `SearchWhereInput` its own full-width row, and put the remaining controls
      in a row below it. Edit filters goes on that row's left, and time,
      granularity, Live, refresh, and Run go on its right.
- Put **context** controls in `leading` (source picker, environment, or the
  `Dashboards / <Page>` breadcrumb trail).
- **If the sticky header row includes any inputs** (selectors, sliders, search,
  time range, Run): **omit `title`**. On two-row dashboard/template pages, put
  the location trail (`Dashboards / <Page>`) in **`leading`** so it shares Row 1
  with the page actions and the toolbar sits in `stickyRow`. Do **not** repeat
  the same label as both `title` and the trail. Top-level tools may omit the
  trail if `<Head><title>` and the sidebar active state are enough. A beta tool
  page (Service Map) puts the page name and Beta badge in `breadcrumbs`, which
  adds a row above the toolbar. See [`beta_features.md`](beta_features.md).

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

// ✅ Single-row tool page (no `stickyRow`): breadcrumbs in header, inputs in same sticky block (no `title`)
<PageLayout
  breadcrumbs={<Breadcrumbs>...</Breadcrumbs>}
  leading={<SourceSelect ... />}
  actions={<TimePicker ... />}
  content={<>...</>}
/>

// ❌ Title + breadcrumbs repeating the same page name
<PageLayout title="Kubernetes Dashboard" breadcrumbs={<Breadcrumbs>… Kubernetes</Breadcrumbs>} />

// ❌ Maturity badge on the nav item. See beta_features.md.
<AppNavLink label="Service map" isBeta />

// ✅ List page: badge in `leading`, immediately after the title
<PageHeader
  title="AI notebooks"
  leading={<Badge size="sm" text="Beta" state="info" />}
/>

// ✅ Detail page with editable name: single breadcrumb trail in `leading` (no duplicate title row, no Beta badge)
<PageHeader
  leading={
    <Breadcrumbs fz="sm">
      <Anchor component={Link} href="/dashboards/list" fz="sm" c="dimmed">
        Dashboards
      </Anchor>
      <InlineNameInput
        value={dashboard.name}
        onCommit={handleRename}
        placeholder="Untitled dashboard"
        aria-label="Dashboard name"
        size="sm"
        headingLevel={3}
      />
    </Breadcrumbs>
  }
  actions={headerActions}
  stickyRow={queryToolbar}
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

## Row 1 header actions (detail pages)

Detail-page headers (`DBDashboardPage.tsx`, `SavedSearchHeader.tsx`) share one
visual grammar for Row 1 `actions`:

- **Compact height everywhere:** `Button size="xs"` and
  `ActionIcon size="input-xs"` with `14px` icons so every control in the row
  aligns at 30px.
- **When to use `Button` vs `ActionIcon`:**
  - **Primary CTA** (at most one, far right):
    `Button variant="primary" size="xs"` with icon + sentence-case label (e.g.
    `Edit with AI`).
  - **Controls displaying dynamic state/count** (e.g. Tags):
    `Button variant="secondary" size="xs" px="xs"` with `14px` icon +
    sentence-case label (`0 tags` / `1 tag`).
  - **Single-purpose utilities & toggles** (Info `(i)`, Favorite, Sharing, Copy
    link, Versions, Code, Terraform, Download, Overflow):
    `ActionIcon variant="secondary" size="input-xs"` with `14px` icon,
    `Tooltip`, and `aria-label`. Do not mix `variant="subtle"` (borderless)
    icons into Row 1; keep `variant="subtle"` for dense list rows/cards.
- **Overflow menu icon:** always `IconDotsVertical` (`⋮`) in
  `ActionIcon variant="secondary" size="input-xs"`.
- **Left-to-right order:** `[transient save status]` → `Info (i)` → `Favorite` →
  `Tags` → `utilities (Sharing, Link, Versions, Code, Terraform)` →
  `Overflow (⋮)` → `[Primary CTA]`.
- **Row separation:** never mix data/query controls (time picker, refresh,
  search, filters, granularity, Run) into Row 1 `actions` — put them in
  `stickyRow`.

## Row 2 controls (`stickyRow`)

Query controls use input height (36px), not the Row 1 compact height. Text
inputs such as search need the room to type in, and matching the taller height
keeps the second row visually separate from Row 1.

- **Buttons (Run, Live):** `size="sm"`.
- **Selects (granularity):** `size="sm"`. Search and time picker use the 36px
  input height.
- **Icon-only buttons (refresh):** `ActionIcon size="input-sm"` with a `16px`
  icon.

## Migrating an existing page

1. Replace `Text size="xl"` title + `Group justify="space-between"` with
   `PageLayout` or `PageHeader` slots.
2. Move time picker and primary actions to `actions`.
3. Move source pickers and badges to `leading`.
4. If the sticky bar has inputs, **do not** set `title`; pass **`breadcrumbs`**
   on `PageLayout` when the route has a hierarchy (breadcrumbs render inside the
   sticky `PageHeader`, not in `content`).
5. Keep `data-testid` on `PageLayout` / page root for E2E tests.
6. Run affected Playwright tests (`packages/app/tests/e2e/`).

## Pages using PageHeader / PageLayout

Target patterns (being rolled out across existing pages):

- **List pages** (Alerts, Dashboards, Saved Searches) — `PageHeader` with
  `title` (and Beta badge in `leading` when beta).
- **Editable detail pages** (`DBDashboardPage.tsx`) — `PageLayout` with
  `header={<PageHeader leading={breadcrumb} actions={headerActions} stickyRow={queryToolbar} />}`:
  `Parent / <InlineNameInput size="sm" />` breadcrumb in `leading`, resource
  actions in `actions`, no Beta badge, and data/query controls (time picker,
  refresh, search, granularity, Run) in `stickyRow`. Provenance metadata
  (`Created by`, `Updated … ago`) belongs behind an `(i)` info popover rather
  than inline header prose. Auto-saving headers only show transient save status
  while saving (`Saving…`) or on error (`Error saving … Retry?`), and stay
  silent when idle.
- **Template dashboards** (Services, Kubernetes, LLM) — `PageLayout` with
  `header={<PageHeader leading={breadcrumb} stickyRow={queryToolbar} />}`:
  `Dashboards / <Page>` trail in `leading` (no `title`; LLM keeps its Beta badge
  beside the trail and its info button in `actions`, see `beta_features.md`).
  Services and LLM split `stickyRow` into two rows: pickers in the first
  (Services adds Edit filters on the right), then the SQL/search input on the
  left of the second with time, refresh, and Run (LLM uses Search) on the right.
  Kubernetes keeps a single `stickyRow`.
- **Team** — custom `PageHeader` `children` (editable name).
- **Service Map** — `PageLayout` with `fillViewport`, `breadcrumbs` (page name +
  Beta badge), `leading` / `actions` (no `title`; top-level tool).
- **Clickhouse Dashboard** — `PageLayout` with `breadcrumbs`, `leading`,
  `actions`, `padded` (no `title`).
- **Client Sessions** — `PageLayout` with custom `PageHeader` containing the
  full single-row query toolbar.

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
