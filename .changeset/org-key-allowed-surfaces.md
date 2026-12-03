---
'@hyperdx/api': patch
'@hyperdx/app': patch
'@hyperdx/common-utils': patch
---

feat: let organization API keys be restricted to the MCP server or the
External API. A key created without a restriction keeps working on both, as
does a personal access key. This closes the bypass where an MCP-only key could
call `/api/v2` and read connections hidden from agents.
