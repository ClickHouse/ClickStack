---
'@hyperdx/common-utils': patch
---

Fix histogram percentiles that came out too high in the bucket just above a 0
boundary, the first default boundary in OpenTelemetry SDKs
