---
'@hyperdx/api': patch
---

fix(mcp): share one time budget across chained queries in trace waterfall, service health, and search denoise

These MCP tools run their queries one after another, and each query got the full per-query time limit. Trace waterfall and service health could take up to four times that limit, and outlast an MCP client's request timeout (60s by default in the MCP SDK). Each later query now gets only the time left, and any query still running when the budget runs out is aborted.
