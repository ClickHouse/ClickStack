---
"@hyperdx/api": patch
---

fix(mcp): apply the top-level `where` of `clickstack_table` and `clickstack_timeseries` to every select item, even when an item's own `where` uses a different language. Previously that item silently counted rows from every service, and the response carried a `warnings` array saying so; that array is no longer returned.
