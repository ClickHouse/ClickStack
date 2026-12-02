---
'@hyperdx/common-utils': patch
'@hyperdx/app': patch
---

fix: use the Map KV items index for SQL filters expanded by `$__filters` in raw
SQL tiles and SQL query dashboard filters, as Lucene filters already do. When
`$__filters` sits where the items column is out of scope, such as above a
`SELECT *` subquery, the query is retried with the previous Map subscript form.
