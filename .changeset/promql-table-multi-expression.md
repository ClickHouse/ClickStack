---
'@hyperdx/common-utils': patch
'@hyperdx/app': patch
'@hyperdx/api': patch
---

fix: query every expression of a PromQL table tile. Table tiles used to run only the first expression and drop the rest without warning; they now return one value column per expression, joined on the label set (and timestamp for range queries), and the editor offers multi-expression editing for table tiles.
