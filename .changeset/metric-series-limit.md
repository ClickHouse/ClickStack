---
'@hyperdx/common-utils': patch
'@hyperdx/cli': patch
---

fix: apply the Series Limit in SQL for single-series gauge, sum, histogram and
exponential histogram charts with a group-by. The query now returns only the top
N groups, ranked like log charts rank them, instead of every group for the
browser to cap. The browser ranked groups by their largest absolute value; the
query ranks them by their highest bucket value, as log charts do. Charts that
compare to the previous period or have a custom ORDER BY keep the browser cap.
The CLI no longer turns a Series Limit of 0 (unlimited) into 1.
