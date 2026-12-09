---
"@hyperdx/common-utils": patch
---

fix: search with a quoted value after `>`, `>=`, `<` or `<=`

`Duration:>"100"` and `Timestamp:>"2024-01-01 10:00:00"` built `Duration > ''` plus a free-text search for the value. They now build the same SQL as the unquoted form.

Saved searches, dashboard tiles, and alerts on either that use the quoted form return different results after this change. They compared the field to an empty string: on number, `Date` and `DateTime` columns that failed with a ClickHouse error, and elsewhere it matched the wrong rows (`<"…"` matched nothing, `>="…"` matched any row whose body contained the value). They now compare the field to the value.
