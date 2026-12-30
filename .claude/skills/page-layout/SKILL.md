---
name: page-layout
description: Add or update app page headers and layout using PageHeader and PageLayout. Use when creating a new page, fixing inconsistent headers, or migrating Service Map / Kubernetes / dashboard pages to the shared layout.
---

# Page layout and headers

Read **`agent_docs/page_layout.md`** before changing any page shell. It is the source of truth for API, examples, and migration steps.

## Quick rules

1. **Default for new pages**: `PageLayout` with `title`, optional `leading` / `actions`, and `content` — only when the sticky bar is **text-only** (no inputs in that bar).
2. **Sticky bar contains inputs** (source pickers, SQL/search, sliders, time range, Run, etc.): **do not** use `PageHeader` / `PageLayout` **`title`**. The sticky row is for controls only. Put **where you are** in the **`breadcrumbs` prop** (renders **inside the sticky `PageHeader`**, above the toolbar) when the page lives under a hierarchy (e.g. `Dashboards` → `Kubernetes`); otherwise you may omit `breadcrumbs` and rely on `<Head><title>`, the sidebar active item, and the empty state copy. A beta tool page still puts its name and Beta badge in that row.
3. **Never** duplicate location: do not set `title="Kubernetes Dashboard"` **and** breadcrumbs that repeat the same page name.
4. **Never** use `<Text size="xl">` as the page title in the body.
5. **Global controls** (time range, Run, Save, sampling, refresh) go in `actions` on a single-row tool page. On a template dashboard, `stickyRow` is two explicit rows under the breadcrumb: context pickers on the left of the first, with Edit filters on its right; the SQL/where input on the left of the second, growing to fill, with `TimePicker` + refresh + `Run`/`Search` in a `wrap="nowrap"` group on its right. The query row may use `wrap="wrap"` as an overflow fallback, but the time/Run group always stays `nowrap`. **Context** pickers go in `leading` only when the page has no `stickyRow`. **Breadcrumbs** use the `breadcrumbs` prop so they stay in the sticky header, not in `content`.
   - **Exception (dashboard detail pages):** when the controls row has 5+ controls (time, granularity, Live, refresh, Edit filters, Run), `SearchWhereInput` gets a full-width row of its own. Edit filters sits on the left of the controls row, next to the time picker and Run, and the rest sit on the right. Services keeps Edit filters on the right of the picker row.
   - **Responsiveness:** fixed-width controls (e.g. `TimePicker` at 350px) set the wrap point of a `wrap="wrap"` row. Wrap them in a shrinkable `Box` (`flex: '1 1 200px'`, `minWidth`, `maxWidth`) and check narrow and wide viewports. See `agent_docs/page_layout.md`.
   - **Own row rule:** with `SearchWhereInput` and 3+ sibling controls in one toolbar, give the input its own full-width row (`Box style={{ flexGrow: 1 }}`) instead of sharing a row. Put the rest below it.
6. **Full-height tools** (maps, large charts): `fillViewport` on `PageLayout`.
7. **Search / Chart Explorer**: keep bespoke toolbars unless the task is explicitly to redesign them.
8. **Beta badges** go on the page, never on the nav item. Read `agent_docs/beta_features.md` before adding or moving one.

## Workflow

1. Read `agent_docs/page_layout.md`.
2. Open a similar page already on `PageHeader` / `PageLayout` (e.g. `AlertsPage.tsx`, `DBServiceMapPage.tsx`, `KubernetesDashboardPage.tsx`).
3. Implement using `@/components/PageLayout` or `@/components/PageHeader`.
4. Preserve or add `data-testid` on the page root for E2E tests.
5. Run `yarn lint:fix` in the repo root when done.
6. If the page has E2E coverage, run the relevant spec under `packages/app/tests/e2e/`.

## Imports

```tsx
import { PageHeader } from '@/components/PageHeader';
import { PageLayout } from '@/components/PageLayout';
```

## Reference implementations

| Page | File | Pattern |
|------|------|---------|
| List page | `AlertsPage.tsx` | `PageHeader` + `title` + `Container` (no inputs in header) |
| Template dashboard (inputs + hierarchy) | `KubernetesDashboardPage.tsx`, `ClickhousePage.tsx` | `PageLayout` + `header={<PageHeader leading={breadcrumbs} stickyRow={toolbar} />}` (breadcrumbs scroll away; controls stay sticky) |
| Tool page (top-level) | `DBServiceMapPage.tsx` | `PageLayout` **without** `title`; `breadcrumbs` holds the page name and Beta badge; `leading` / `actions` for inputs |
| Custom toolbar | `SessionsPage.tsx` | `PageLayout` + `header` = custom `PageHeader` `children` with `growing` (single-row inputs, no `title`) |
| Custom title | `TeamPage.tsx` | `PageHeader` with `children` only |
