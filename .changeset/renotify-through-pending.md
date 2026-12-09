---
'@hyperdx/api': patch
---

fix: keep the re-notify interval when a firing alert with consecutive windows
drops to PENDING. One missed evaluation (a failed query, a restarted check, a
run longer than the interval) leaves fewer breaching rows in the lookback, so
the group went PENDING, lost its last notification time, and notified again as
soon as it was ALERT again, before the interval ended.
A PENDING row also no longer takes `fired` from a resolved row, so a new
incident that never reaches ALERT doesn't send a resolve notification.
A catch-up run that covers an OK window and then a new breach now counts as one
incident, as it already did with a single window: a repeat inside the interval
stays quiet, and the resolve still goes out when the group recovers.
