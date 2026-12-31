# Stack

Keep a group of items in one column, even when the screen gets wider.

## When to use

Use Stack when people read items from top to bottom. In the
[reminder inbox](../../apps/web/src/reminders/components/reminder-inbox.ts), a 4px gap
keeps the reminder type, title and time together. A [Row](row.md) places
the actions beside that group when space allows.

Compare **Gap · xsmall** with **Gap · large**. Choose a small gap for
details about one item and a larger gap to separate groups.

## When to avoid

Use [Grid](grid.md) when cards can share a line and [Row](row.md) for
items that belong side by side. Use [Page](page.md) to arrange a page
header and its sections. For a group with its own title and action,
use [Section](section.md).

## Anatomy and spacing

Stack adds space only between children. It adds no margin, padding or
border. The dashed outline and filled tiles in the examples show where
each gap starts and ends.

Children stretch to fill the column by default. To keep a button only
as wide as its label and padding, put it in a [Row](row.md) inside the Stack.

The default is **medium** (12px). The eight [gap sizes](foundations.md)
range from 2px to 48px at the default text size. They stay the same in
wall mode. To give two groups more space than their contents, put each
group in its own Stack and set a larger gap on the parent.

## Variants and states

The default container is a div. Use a list for a set of errands, a form
for inputs submitted together or a named section for a distinct part of
a page. Pass that element directly to Stack to avoid an extra wrapper.

## Interaction and accessibility

Stack adds no focus stop. Put children in reading order. In a list, give
each item its own `li` so screen readers can count the items.
A form keeps its submit handler and a section keeps its accessible name.

[Implementation](../../apps/web/src/components/ui/stack.ts) · [Cases](../../apps/web/test/components/ui/stack.cases.ts) · [Foundations](foundations.md)
