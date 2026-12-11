---
name: page-layout
description:
  Add or update app page headers and layout using PageHeader and PageLayout. Use
  when creating a new page, fixing inconsistent headers, or migrating Service
  Map / Kubernetes / dashboard pages to the shared layout.
---

# Page layout and headers

Read **`agent_docs/page_layout.md`** before changing any page shell. It is the
source of truth for API, examples, and migration steps.

## Quick rules

1. **Default for new pages**: `PageLayout` with `title`, optional `badge` /
   `actions`, and `content`. Query controls go in `toolbar`, not in the name
   row.
2. **Sticky bar contains inputs** (source pickers, SQL/search, sliders, time
   range, Run, etc.): keep `title` for the page name. Put those inputs in
   `toolbar`. Parent crumbs go in `breadcrumbs` on the name row (e.g.
   `Dashboards` / `Kubernetes`). A beta page puts its badge in `badge`, next to
   the name.
3. **Never** duplicate location: do not set `title="Kubernetes Dashboard"`
   **and** breadcrumbs that repeat the same page name.
4. **Never** use `<Text size="xl">` as the page title in the body.
5. **Page actions** (New, Import, Save) go in `actions`, right-aligned. **Query
   controls** (source, time range, Run, sampling) go in `toolbar`.
   **Breadcrumbs** are parent links on the name row, before `title`.
6. **Full-height tools** (maps, large charts): `fillViewport` on `PageLayout`.
7. **Search / Chart Explorer**: keep bespoke toolbars unless the task is
   explicitly to redesign them.
8. **Beta badges** go on the page, never on the nav item. Read
   `agent_docs/beta_features.md` before adding or moving one.

## Workflow

1. Read `agent_docs/page_layout.md`.
2. Open a similar page already on `PageHeader` / `PageLayout` (e.g.
   `AlertsPage.tsx`, `DBServiceMapPage.tsx`, `KubernetesDashboardPage.tsx`).
3. Implement using `@/components/PageLayout` or `@/components/PageHeader`.
4. Preserve or add `data-testid` on the page root for E2E tests.
5. Run `yarn lint:fix` in the repo root when done.
6. If the page has E2E coverage, run the relevant spec under
   `packages/app/tests/e2e/`.

## Imports

```tsx
import { PageHeader } from '@/components/PageHeader';
import { PageLayout } from '@/components/PageLayout';
```

## Reference implementations

| Page                              | File                                                | Pattern                                                                                                 |
| --------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| List page                         | `AlertsPage.tsx`                                    | `PageHeader` + `title` + `Container` (no inputs in header)                                              |
| Tool page with inputs + hierarchy | `KubernetesDashboardPage.tsx`, `ClickhousePage.tsx` | `PageLayout` with parent `breadcrumbs`, `title`, and `toolbar`                                          |
| Tool page (top-level)             | `DBServiceMapPage.tsx`                              | `PageLayout` with `title`, `badge`, and `toolbar`                                                       |
| Custom toolbar                    | `SessionsPage.tsx`                                  | `PageLayout` + `header` = custom `PageHeader` `children` with `growing` (single-row inputs, no `title`) |
| Custom title                      | `TeamPage.tsx`                                      | `PageHeader` with `children` only                                                                       |
