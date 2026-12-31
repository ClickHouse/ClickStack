---
'@hyperdx/app': patch
'@hyperdx/common-utils': patch
---

feat: narrow a row lookup to the parts that can hold the row. When the row id pins `_block_number`, the lookup adds `_part IN (SELECT name FROM system.parts ...)` for the active parts whose `min_block_number` to `max_block_number` range holds it, in the same statement as the row, so a merge can't leave it naming parts that are gone. It reads every part as before if that finds nothing or fails, e.g. without access to `system.parts`.
