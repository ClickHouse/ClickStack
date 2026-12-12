---
"@hyperdx/api": patch
---

fix(mcp): MCP guidance now covers the OpenTelemetry semantic-convention keys sent by the ClickStack SDKs (with legacy fallbacks), and `clickstack_describe_source` adds a `usage.otelKeys` hint for trace and log sources. Lucene and StatusCode examples that returned errors or no rows (`level:error`, unprefixed map keys, `_exists_`, `StatusCode:STATUS_CODE_ERROR`) are fixed, and `clickstack_trace_waterfall` with `pickBy: "first_error"` now finds traces whose span status is `Error`.
