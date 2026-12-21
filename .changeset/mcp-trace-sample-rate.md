---
'@hyperdx/api': patch
'@hyperdx/common-utils': patch
---

fix(mcp): MCP tools now correct for a trace source's sample rate. `clickstack_table`, `clickstack_timeseries`, `clickstack_query_tile(s)`, event patterns, emerging signals, event deltas, search denoise, and the trace time breakdown weight each span by `sampleRateExpression`, as dashboards and alerts already do. `clickstack_list_sources` shows the sample-rate column so raw SQL can weight it too.
