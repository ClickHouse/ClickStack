---
"@hyperdx/app": patch
---

feat: chart a property from the row side panel. Hovering a property in the search page's row side panel now offers "Chart count grouped by" for any value, and "Chart average of" for numbers and for strings that look like numbers (such as Map attributes). Both open the chart explorer on the searched source and time range, with the search's where clause and sidebar filters as the series condition; a Lucene where clause is converted to SQL when it has to share that condition with filters. Averaging skips rows whose value isn't a number. The property action buttons now show their tooltip right away instead of after the browser's title delay.
