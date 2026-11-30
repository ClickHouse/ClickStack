---
'@hyperdx/app': minor
---

feat: refresh the chart explorer and chart editor UI

- The AI assistant is a sparkles button in the page header that opens a popover,
  and its last change can be undone.
- "Save to dashboard" is a labeled button, and explorer charts are named
  automatically when saved.
- The explorer has a sticky page header: mode switch and source on the left of the first row with Save to dashboard and the AI assistant on the right; chart type on the left of the second row with the time range, granularity and Run on the right.
  source on the left, and the time range, granularity and Run on the right.
- Chart type is an icon switcher that names the selected type, and the header is the same in every mode.
- Each series and formula sits in a card with the color the chart draws it in.
- Display Settings opens in the editor's side panel next to the alert panel, not
  in a drawer.
- Series display settings open in a popover.
