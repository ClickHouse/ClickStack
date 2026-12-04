---
'@hyperdx/common-utils': minor
'@hyperdx/api': minor
'@hyperdx/app': minor
---

feat: alerts can wait for several passing windows before they resolve

A new optional `numConsecutiveWindowsToResolve` setting keeps a firing alert in
ALERT, without a resolve notification, until its condition has passed in that
many consecutive windows, counted per group. It cuts the fire/resolve flapping
of a value that hovers around the threshold. Set it under the alert's advanced
settings, the external API, or `clickstack_save_alert`. Unset resolves on the
first passing window, as before.
