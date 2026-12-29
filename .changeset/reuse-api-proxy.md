---
'@hyperdx/app': patch
---

fix: reuse one `/api/*` proxy instead of creating one per request, which leaked
memory in the app server
