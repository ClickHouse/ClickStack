---
'@hyperdx/api': patch
---

fix: `clickstack_patch_dashboard` accepts a tile from `clickstack_get_dashboard` or `clickstack_get_dashboard_tile` passed back unchanged. Its `tile` now takes an optional `id`, which must match `tileId`.
