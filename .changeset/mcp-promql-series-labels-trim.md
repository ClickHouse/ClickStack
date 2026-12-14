---
'@hyperdx/api': patch
---

fix(mcp): keep PromQL results with many series under the response size limit

`clickstack_promql` and `clickstack_query_tile` on a PromQL tile kept the labels of every series after cutting the rows, so a query matching a few thousand series returned several MB instead of about 50,000 chars. The result now keeps the rows that fit together with the labels of the series they name, notes when the last series is cut partway, and suggests aggregating with `sum by ()` and ranking with `topk()` to see the series that matter.
