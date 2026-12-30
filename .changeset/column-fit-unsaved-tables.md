---
'@hyperdx/app': patch
---

feat: double-click a column's resize handle to fit it to its content in tables
that don't save their column widths, such as dashboard search tiles and the side
panel's surrounding context. Their last column now fills the table after a fit
or a drag, instead of leaving an empty strip on the right.
