---
'@hyperdx/common-utils': patch
'@hyperdx/app': patch
---

fix: use the Map KV items index for values excluded in the search sidebar. A
filter on a Map key, `Map['k'] NOT IN (...)`, now renders as
`NOT has(<items>, ...)`. The text index answers that without reading the Map's
data, which `NOT IN` can't use it for. Only filters in a chart config's
`filters` are rendered this way, so a typed `where` is unchanged, and the
filters themselves stay SQL in the URL and saved searches.
