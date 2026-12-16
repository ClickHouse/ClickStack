# Beta badges

A feature that is still in beta is marked on the page, next to the page name. The sidebar does not show a Beta badge.

The nav is a list of destinations. A badge on each unfinished item crowds that list, and it disappears when the nav collapses to icons. The page is where someone decides whether to trust the feature, so the badge belongs there.

## Mark the page

Use the click-ui `Badge` (not Mantine's `Badge`). Do not add a second beta pill component.

```tsx
import { Badge } from '@clickhouse/click-ui';

<Badge size="sm" text="Beta" state="info" />
```

The text is `Beta`. Size is `sm`. State is `info`.

### List or settings page (title in the header)

`PageHeader` renders `leading` immediately after `title`. Pass the badge there. Do this only when the sticky bar has no inputs. See [`page_layout.md`](page_layout.md).

```tsx
<PageHeader
  title="AI notebooks"
  leading={<Badge size="sm" text="Beta" state="info" />}
/>
```

### Tool page (inputs in the sticky header)

Do not set `title` when the sticky bar has inputs. Put the page name and the badge in `breadcrumbs`, above the toolbar. Service map does this (`packages/app/src/DBServiceMapPage.tsx`). Show that row on every state of the page, including the empty state, so the badge does not depend on data loading.

```tsx
<PageLayout
  breadcrumbs={
    <Group gap="xs" wrap="nowrap">
      <Text size="sm" fw={500}>
        Service map
      </Text>
      <Badge size="sm" text="Beta" state="info" />
    </Group>
  }
  leading={sourceSelect}
  actions={headerActions}
  content={/* ... */}
/>
```

### Detail page with an editable name (breadcrumb in `leading`)

Use this for a detail page whose sticky header keeps its controls on one row, such as a time picker and refresh button. Put the parent link, the object name, and the Beta badge in a single `<Breadcrumbs fz="sm">` inside `PageHeader`'s `leading` slot. Do not repeat the object name in both `breadcrumbs` and `leading`.

This is the exception to the `breadcrumbs` rule for pages with inputs in the sticky header. `breadcrumbs` renders as its own row above the toolbar, so a trail there splits the controls onto two lines. The trail in `leading` keeps the name, badge, and actions on one row.

```tsx
<PageHeader
  leading={
    <Breadcrumbs fz="sm">
      <Anchor component={Link} href="/dashboards" fz="sm" c="dimmed">
        Dashboards
      </Anchor>
      <Group gap="xs" wrap="nowrap" miw={0}>
        <Text fz="sm" fw={500}>
          {name}
        </Text>
        <Badge size="sm" text="Beta" state="info" />
      </Group>
    </Breadcrumbs>
  }
  actions={headerActions}
/>
```

### Beta section inside another page

A beta view that is not its own nav destination still carries the badge on that view. The service map inside a trace (`ServiceMapSidePanel`) and the LLM dashboard breadcrumb do this. Do not also add a sidebar badge for them.

## Do not

- Do not add `isBeta`, or any badge, to `AppNavLink` or `NAV_LINKS`. That flag was removed so the nav stays a plain list of destinations.
- Do not put the badge only in a tooltip, an empty-state sentence, or a help menu. The page header has to show it.
- Do not write `BETA` or `Beta feature`. The badge text is `Beta`.

`Experimental` is a different label (Terraform export, the in-product AI assistant). Leave those as they are. The same placement rule applies if you add another one: on the surface that is experimental, not in the nav.
