---
'@hyperdx/common-utils': patch
'@hyperdx/app': patch
'@hyperdx/api': patch
---

fix: gauge metric charts, alerts, and MCP queries now use the latest point in each time bucket by timestamp. Before, the bucket value was whichever row ClickHouse read last, so it could change with insert order until background merges ran.
