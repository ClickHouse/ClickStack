---
'@hyperdx/app': minor
'@hyperdx/common-utils': minor
---

Highlight the active Lucene query's terms in the search results table, so it is
visible why each row matched. Bare terms highlight in every column; field-scoped
terms (`ServiceName:checkout`) only in that column. Negations, ranges and
regexes are skipped. The in-table find box replaces these highlights while it
has a query, and a toolbar toggle turns them off.
