---
'@hyperdx/api': minor
'@hyperdx/app': minor
'@hyperdx/common-utils': minor
---

feat: "All" on a SQL query filter now gives other filters' options queries every option too, as it does for tiles, and they wait for the options to load. Filters whose options queries reference each other in a loop that includes an "All" filter are disabled, with an error on the filters and their tiles; the filter editor won't save such a loop, and MCP warns on save and fails tile runs.
