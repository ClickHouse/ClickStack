---
'@hyperdx/api': patch
---

fix(mcp): Look up a webhook by ID with `clickstack_get_webhook` and update individual fields with `clickstack_save_webhook`. Omitted fields are preserved unless the destination changes, in which case omitted headers, query parameters and body are cleared.
