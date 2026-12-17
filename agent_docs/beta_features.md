# Beta badges

A feature that is still in beta is marked on the page, next to the page name. The sidebar does not show a Beta badge.

The nav is a list of destinations. A badge on each unfinished item crowds that list, and it disappears when the nav collapses to icons. The page is where someone decides whether to trust the feature, so the badge belongs there.

## Mark the page

Where the badge goes depends on whether the page title is editable.

- **Static title** (list pages, tool pages, template dashboards such as Services, Kubernetes, and LLM, and Service map): the page is a beta feature, so show the badge next to the page name. It stays on the page for as long as the feature is beta.
- **Editable title** (an `InlineNameInput` for a user-named object: dashboard, AI notebook, app, saved search): no badge. The parent list page already carries it, and a badge beside a name the user edits crowds the header.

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

### Beta section inside another page

A beta view that is not its own nav destination still carries the badge on that view. The service map inside a trace (`ServiceMapSidePanel`) does this. Do not also add a sidebar badge for them.

## Do not

- Do not add `isBeta`, `badgeText`, or any badge to `AppNavLink` or `NAV_LINKS`. Those props were removed so the nav stays a plain list of destinations.
- Do not show the Beta badge on a page whose title is an editable name (e.g. an individual App, AI notebook, or dashboard). The parent list page already carries it.
- Do not put the badge only in a tooltip, an empty-state sentence, or a help menu. The page header has to show it.
- Do not write `BETA` or `Beta feature`. The badge text is `Beta`.

`Experimental` is a different label (Terraform export, the in-product AI assistant). Leave those as they are. The same placement rule applies if you add another one: on the surface that is experimental, not in the nav.
