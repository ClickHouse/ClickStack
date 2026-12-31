---
"@hyperdx/api": patch
---

fix: stop MCP `clickstack_save_source` from silently deleting source settings it never showed the agent (query settings, disabled, service version, span links, table filter, series table). Updates now report any cleared fields as `removedFields`. The deprecated `tableFilterExpression` can only be kept or cleared, not set or changed.
