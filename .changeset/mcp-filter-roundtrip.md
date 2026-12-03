---
'@hyperdx/api': patch
---

fix: MCP dashboard filters and tiles from `clickstack_get_dashboard` and `clickstack_get_dashboard_tile` can be passed back unchanged to `clickstack_save_dashboard` and `clickstack_patch_dashboard`. MCP output now leaves out the filter fields a filter type fixes to one value, which the save schema rejects, and `clickstack_patch_dashboard` accepts an optional `tile.id` that must match `tileId`.
