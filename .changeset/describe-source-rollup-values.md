---
"@hyperdx/api": patch
"@hyperdx/common-utils": patch
---

fix: clickstack_describe_source returns column value samples (`lowCardinalityValues`) for sources with a KV rollup table, and reports `samplingWarnings` when sampling returns nothing instead of claiming the values are real. `tcFromSource` now rejects hydrated Mongoose documents at compile time.
