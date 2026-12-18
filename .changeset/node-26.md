---
'@hyperdx/api': minor
'@hyperdx/app': minor
'@hyperdx/common-utils': minor
'@hyperdx/cli': minor
---

chore: require Node.js 26.15.1 or later (previously 22.16.0). 26.15.1 is the first release with the `JSON.parse` CVE fix. The Docker image now builds on `node:26.15.1-alpine`.
