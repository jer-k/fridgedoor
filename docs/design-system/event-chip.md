# Event Chip

Show a single calendar event on one line, with an optional time and color dot.

## When to use

Try **Long title** to see how a compact label fits inside a calendar
button. The button can announce the full event and date even when the
title ends in an ellipsis.

This example has no current app caller. Keep the existing labels in
[Month Grid](../../apps/web/src/components/month-grid.ts) and
[Time Grid](../../apps/web/src/components/time-grid.ts). They adapt to
the space available and show details such as events continuing into another day.

## When to avoid

Use [Agenda](agenda.md) to browse upcoming plans and [Calendar Details](calendar-details.md)
to open an event. Use [Chips](chips.md) to let someone select a filter.
Event Chip has no selection state.

## Anatomy and spacing

The dot, title and time share one line. The dot is half the height of
the current font size. A gap of 0.4em separates each part. The time uses
tabular numbers and takes at most 45% of the row. The surrounding button
or list item provides the padding, border and any tap target.

## Variants and states

- Show a time for a **Timed event** and omit it for an **All-day event**.
- Omit the dot when calendar color carries no useful information.
- Keep titles and times separate so each can follow its own reading direction.
  A blank title displays “Untitled event”.

## Interaction and accessibility

Only the surrounding button receives focus. Press Enter or Space to activate
it. In the examples, “Event opened” confirms the press. A plain list entry
has no action. Keep the full title available to assistive technology and
provide a way to read truncated text in the event details.

[Implementation](../../apps/web/src/components/event-chip.ts) · [Cases](../../apps/web/test/components/event-chip.cases.ts) · [Foundations](foundations.md)
