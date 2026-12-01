---
'@hyperdx/app': patch
---

feat: add a "Remove filters from URL" button to the dashboard warning banner
shown when the URL carries filter values that match no dashboard filter. It
clears the stale/mismatched URL state in one click and dismisses the banner,
leaving declared filter selections untouched.
