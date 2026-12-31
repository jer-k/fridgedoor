# Dashboard Grid

Arrange the widgets someone chooses for Today in their saved order.

## When to use

Use Dashboard Grid for a customized Today display where some widgets need
the full row and others can sit side by side. In **Gallery**, turn off
**Show meal plan**. The calendar fills the space Dinner leaves behind.
Turn it back on to see them share the row again.

## When to avoid

Use [Grid](grid.md) for equal columns of related items and [Stack](stack.md)
for a single sequence. Use [Card](card.md) for the surface of one widget.
Keep the choice of which widgets to show in the Today layout editor.

## Anatomy and spacing

The grid uses a 16px gap in both directions. Two 360px columns fit when the
grid has at least 736px of space. Below that width, every widget fills one
row. Measure the space inside the page, excluding its padding.

Widgets align at the top and keep their own height. The grid adds no
border or outer padding. A wide widget always gets its own row.
Two consecutive slim widgets share a row when they fit. A slim widget
alone before a wide widget or at the end fills its row without changing
its saved width.

## Variants and states

- **Gallery** lets the calendar and dinner share a row when space allows.
  The departure reminder spans both columns.
- **Single column** shows how those widgets stack in a narrow container.
- **Meal plan hidden** starts with Dinner absent. A widget with no content
  takes up no space. Turn the switch back on to restore it in place.

## Interaction and accessibility

Keep widget IDs stable when the order changes. Follow the same reading and
keyboard order at every width. The widgets supply their headings and
controls. The example switch demonstrates a change in content.

[Implementation](../../apps/web/src/components/dashboard-grid.ts) · [Cases](../../apps/web/test/components/dashboard-grid.cases.ts) · [Foundations](foundations.md)
