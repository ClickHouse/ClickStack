---
'@hyperdx/common-utils': patch
'@hyperdx/app': patch
---

fix: use the Map KV items index for `NOT IN` on a Map key.
`Map['k'] NOT IN (...)` now renders as `NOT has(<items>, ...)` in the search
sidebar's excluded values, dashboard filters, `$__filters`, and a typed
`where`. The text index answers that without reading the Map's data, which
`NOT IN` can't use it for.
