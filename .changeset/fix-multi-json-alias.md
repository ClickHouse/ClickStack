---
'@hyperdx/common-utils': patch
'@hyperdx/app': patch
---

Fix opening a row when one alias expression reads more than one JSON path. The alias map now restores every JSON replacement in the expression instead of only the last one.
