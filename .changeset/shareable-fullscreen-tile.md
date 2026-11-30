---
'@hyperdx/app': minor
---

feat: keep the fullscreen dashboard tile in the `fullscreenTileId` URL param,
so a single tile can be shared by link. Opening the link lands on that tile in
fullscreen, browser back/forward opens and closes it, and the other dashboard
URL params (time range, granularity, where, filters, group state) are kept.
