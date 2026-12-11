# Beta badges

A feature that is still in beta is marked on the page, next to the page name.
Nav links do not show a Beta badge.

The nav is a list of destinations. A badge on each unfinished item crowds that
list, and it disappears when the nav collapses to icons. The page is where
someone decides whether to trust the feature, so the badge belongs there.

## Mark the page

Use the click-ui `Badge`. Do not add a second beta pill component.

```tsx
import { Badge } from '@clickhouse/click-ui';

<Badge size="sm" text="Beta" state="info" />;
```

The text is `Beta`. Size is `sm`. State is `info`.

### List or settings page (title in the header)

Pass the badge in `badge`. It renders immediately after the name. Page actions
stay in `actions`. See [`page_layout.md`](page_layout.md).

```tsx
<PageHeader
  title="AI notebooks"
  badge={<Badge size="sm" text="Beta" state="info" />}
/>
```

### Tool page (inputs in the sticky header)

The page name is still `title`, at the same size as a list page. Put query
controls in `toolbar`, not in the name row. Parent crumbs, when the page is
nested, go in `breadcrumbs` and stop before the current page. Show the name and
badge on every state of the page, including the empty state, so the badge does
not depend on data loading. Service map does this
(`packages/app/src/DBServiceMapPage.tsx`).

```tsx
<PageLayout
  title="Service map"
  badge={<Badge size="sm" text="Beta" state="info" />}
  toolbar={
    <Group justify="space-between" wrap="nowrap">
      {sourceSelect}
      {headerActions}
    </Group>
  }
  content={/* ... */}
/>
```

### Beta section inside another page

A beta view that is not its own nav destination still carries the badge on that
view. The service map inside a trace (`ServiceMapSidePanel`) does this. Do not
also add a nav-link badge for it.

## Do not

- Do not add `isBeta`, or any badge, to `AppNavLink` or `NAV_LINKS`. That flag
  was removed so the nav stays a plain list of destinations.
- Do not put the badge only in a tooltip, an empty-state sentence, or a help
  menu. The page header has to show it.
- Do not write `BETA` or `Beta feature`. The badge text is `Beta`.

`Experimental` is a different label (Terraform export, the in-product AI
assistant). Leave those as they are. The same placement rule applies if you add
another one: on the surface that is experimental, not in the nav.
