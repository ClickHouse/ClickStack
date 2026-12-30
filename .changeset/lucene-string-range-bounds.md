---
"@hyperdx/common-utils": patch
---

Fix Lucene ranges such as `ServiceName:[007 TO api]` on String and FixedString
fields. When either bound is non-decimal, compare both bounds as text so `007`
keeps its leading zeros and values equal to an inclusive bound are included.
