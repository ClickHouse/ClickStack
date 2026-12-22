---
'@hyperdx/api': patch
'@hyperdx/app': patch
---

fix: update the MongoDB driver to 7.x (CVE-2026-126837). The session store now
needs a server compatible with MongoDB 4.4 or later. `MONGO_URI` can no longer
contain `useNewUrlParser`, `useUnifiedTopology`, `authMechanism=MONGODB-CR`, or
AWS keys and session tokens; with `MONGODB-AWS`, supply credentials through the
environment or an IAM role.
