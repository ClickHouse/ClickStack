---
'@hyperdx/app': patch
---

fix: creating a webhook from an alert's "Add New Incoming Webhook" button now closes the dialog only after the new webhook is selected. Before, the dialog closed first, and picking the webhook by hand while the automatic selection was still pending cleared it, so saving failed with an empty webhook.
