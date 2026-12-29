---
'@hyperdx/app': patch
---

Fix table chart CSV downloads that omitted rows after the first 4,000. Exports now include all loaded rows up to the table's 10,000-row limit.
