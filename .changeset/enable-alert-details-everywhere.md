---
'@hyperdx/app': minor
---

feat: enable the alert details page (`/alerts/:id`) in all deployments. Removes
the `NEXT_PUBLIC_ENABLE_ALERT_DETAILS` flag that previously gated it, so private,
OSS, and LogHouse environments now get the same alert details page already
enabled in cloud.
