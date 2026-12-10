---
"@hyperdx/api": minor
---

feat(mcp): `clickstack_patch_dashboard` and `clickstack_save_dashboard` now refuse changes that would delete tile alerts (a tile changed to a type that cannot alert, removed, or made to depend on a data source or connection variable) and list the affected alerts. Detach them with `clickstack_save_alert` or delete them with `clickstack_delete_alert`, then retry. `clickstack_get_dashboard` returns a top-level `alerts` list, and `clickstack_get_alert` list entries include `dashboardId`/`tileId` for tile alerts.
