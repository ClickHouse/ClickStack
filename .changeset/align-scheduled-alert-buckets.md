---
'@hyperdx/common-utils': patch
'@hyperdx/api': patch
---

fix: align ClickHouse alert query time buckets with scheduled alert windows (`scheduleOffsetMinutes` and `scheduleStartAt`) so non-epoch-aligned windows are not split across clock boundaries
