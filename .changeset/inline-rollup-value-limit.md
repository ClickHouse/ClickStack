---
'@hyperdx/common-utils': patch
---

fix: inline the value limit in the KV rollup filter query so filter values load
when the rollup table is Distributed. #2643 brought back the bound `Int32`
parameter that #2474 had removed.
