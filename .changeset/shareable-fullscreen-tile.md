---
'@hyperdx/app': minor
---

feat: keep the fullscreen dashboard tile in the URL, so a single tile can be
shared by link. `fullscreenTileId` holds the tile, and `fullscreenFrom`,
`fullscreenTo` and `fullscreenGranularity` hold the range and granularity
picked inside the fullscreen view, separate from the dashboard's own. Opening
the link lands on that tile in fullscreen, browser back/forward steps through
the view, and the other dashboard URL params are kept.
