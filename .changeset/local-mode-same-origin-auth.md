---
'@hyperdx/common-utils': patch
'@hyperdx/app': patch
---

fix: in local mode, keep ClickHouse credentials in the `Authorization` header
when ClickHouse is on the same origin as the UI (as with the ClickStack UI
served by ClickHouse at `/clickstack`). Before, the username and password were
always put in the query string, where proxy and load balancer access logs
recorded them.
