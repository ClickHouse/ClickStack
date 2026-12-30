---
"@hyperdx/api": patch
---

`clickstack_service_health` now flags an error-rate jump on a low-traffic service when the jump is too large to be chance (for example 0/44 to 9/34 errors), and reports its new error groups. Summaries for low-volume services now say the thresholds were not applied, instead of "No metric crossed a threshold".
