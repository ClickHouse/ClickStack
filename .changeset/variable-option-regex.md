---
"@hyperdx/app": minor
"@hyperdx/api": minor
"@hyperdx/common-utils": minor
---

feat: add a name regex to data source and connection dashboard variables. The dropdown offers only the sources or connections whose name matches, and the regex can reference other variables (`^$env-`), so one variable's options can follow another's selection. Matching ignores case unless the regex is written as `/regex/`, and the editor previews which options the regex matches as you type.
