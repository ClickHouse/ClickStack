---
'@hyperdx/api': patch
---

fix: sessions work when MongoDB starts after the API. The session store now
connects once the API's own MongoDB connection succeeds, so login and
registration no longer return 500 until the API is restarted.
