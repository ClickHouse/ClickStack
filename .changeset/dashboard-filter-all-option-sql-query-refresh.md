---
'@hyperdx/app': patch
---

fix: refetch the options of SQL query filters set to "All" on every dashboard refresh, so "All" picks up new values even when the filter's query ignores the time range.
