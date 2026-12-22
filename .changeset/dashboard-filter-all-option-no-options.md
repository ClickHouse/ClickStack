---
'@hyperdx/api': patch
'@hyperdx/app': patch
'@hyperdx/common-utils': patch
---

fix: stop "All" on a SQL query dashboard filter from matching everything when its query returns no options. Tiles that use the variable, and other filters' queries that need its options, now show an error instead of running unfiltered. MCP tile runs fail only the tiles that use it.
