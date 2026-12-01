---
'@hyperdx/app': patch
---

fix: show the date on every x-axis tick of time charts below daily granularity
when the range spans more than a day (e.g. last 7 days at 12 hour granularity).
Those ticks repeated only the time of day after the first one; they now show the
date and time.
