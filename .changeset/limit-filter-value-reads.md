---
'@hyperdx/common-utils': patch
'@hyperdx/app': patch
'@hyperdx/api': patch
---

fix: run at most four filter value text index reads at once per connection in
each browser tab or API process. The search filter panel used to start every
batch together, so on a slow service one page load held about ten proxy requests
open per Map column.
