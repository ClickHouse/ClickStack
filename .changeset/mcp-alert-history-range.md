---
"@hyperdx/api": minor
---

MCP: `clickstack_get_alert` accepts `startTime`/`endTime`. With an alert ID it returns `firings[]` (fired at, cleared at, peak value) across the whole window; without one, each alert gets `firedInRange`, `firingCount`, `firstFiredAt` and `lastClearedAt`. Evaluation history now reports the alert condition's state, with failed notifications as `notificationError` instead of an `ERROR` state.
