---
"@hyperdx/common-utils": patch
---

fix: search with a quoted value after `>`, `>=`, `<` or `<=`

`Duration:>"100"` and `Timestamp:>"2024-01-01 10:00:00"` built `Duration > ''` plus a free-text search for the value. They now build the same SQL as the unquoted form.
