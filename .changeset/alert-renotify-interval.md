---
'@hyperdx/common-utils': minor
'@hyperdx/app': minor
'@hyperdx/api': minor
---

feat: alerts get an opt-in "Re-notify every N minutes" setting (`renotifyIntervalMinutes`). While an alert keeps firing it notifies at most once per interval; unset keeps today's behaviour of notifying on every evaluation. Resolve notifications are unchanged.
