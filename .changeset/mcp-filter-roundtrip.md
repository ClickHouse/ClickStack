---
'@hyperdx/api': patch
---

fix: MCP dashboard filters from `clickstack_get_dashboard` can be saved back with `clickstack_save_dashboard` unchanged. MCP output now leaves out the fields a filter type fixes to one value (the mode flags on every type but QUERY_EXPRESSION, and the selection limits on data source and connection variables), which the save schema rejects.
