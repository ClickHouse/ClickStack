---
'@hyperdx/common-utils': patch
'@hyperdx/api': patch
'@hyperdx/app': patch
---

feat: tile and inline alert notifications format the value and threshold with the chart's number format for the alerted series, e.g. "6s exceeds 1s" instead of "6000000000 exceeds 1000000000". The decimal places are raised when needed so the threshold is never rounded.
