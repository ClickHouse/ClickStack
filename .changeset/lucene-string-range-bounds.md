---
"@hyperdx/common-utils": patch
---

Fix Lucene range searches on String and FixedString fields when a bound
contains text such as `api` or `0x10`. Ranges like `ServiceName:[007 TO api]`
now compare both bounds as text and preserve leading zeros.
