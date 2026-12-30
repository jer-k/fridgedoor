# Grid

Give related items equal space and let them move to the next row when
the available width changes.

## When to use

Use Grid to compare [cards](card.md), show a set of numbers or arrange
related [fields](field.md) such as minutes and seconds. Choose the
smallest column that still leaves room to read and use each item.

## When to avoid

Use [Stack](stack.md) when people need to follow one sequence from top to bottom.
Use [Row](row.md) for a label and a button that should keep its own width. Use a
table when row and column headings give each value its meaning.

## Anatomy and spacing

Grid gives every column the same width. It fits as many as it can and
shares the remaining space between them. A single item fills the row.
When the last row is incomplete, its items stay aligned with the row above.

The default gap is 12px in both directions. Use the same gap scale as
Stack and Row. Grid adds no outer padding, margin or border. The dashed
line in these examples shows the space available to the grid.

## Variants and states

- **Narrow** starts at 7rem (112px at the default text size). Use it for
  short labels or numbers.
- **Medium** starts at 11rem (176px). Try it for a pair of form fields.
  With the default gap, two columns fit at 364px.
- **Wide** starts at 26rem (416px). Choose it for cards with longer
  content or several controls.

If the container is narrower than the chosen minimum, the column shrinks
to fit. Allow text inside each item to wrap. Try **Long content** and
increase the text size to check the result.

## Interaction and accessibility

Keep items in reading order. The first item appears on the right in a
right-to-left layout. Grid adds no keyboard behavior. A list of items
can use a list element with a list item for each child. Keep each
interactive control’s label and focus behavior inside its own item.

[Implementation](../../apps/web/src/components/ui/grid.ts) · [Cases](../../apps/web/test/components/ui/grid.cases.ts) · [Foundations](foundations.md)
