---
'@hyperdx/common-utils': patch
'@hyperdx/api': patch
---

feat: a new `CHECK_ALERTS_MAX_OPEN_CONNECTIONS` setting sets how many alert queries can run on one ClickHouse connection at once. All alerts of a connection share one client, which opened at most 10 sockets, so at most 10 alert queries ran at a time, even with a higher `--concurrency`. Unset keeps 10, and values above 1024 use 1024, the most `--concurrency` allows.
