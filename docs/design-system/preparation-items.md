# Preparation Items

Check off chores that need to be done before leaving for an event.

## When to use

Use Preparation Items for personal chores already linked to a departure.
In **Calendar inline**, check off **Pack swim bag**, then try **Unlink**.
In the app, checking it off also marks it done in Tasks. Unlinking removes
it from this departure and leaves the chore in Tasks. Storybook uses sample
data and never changes a household’s chores.

## When to avoid

Use [Chore Progress Card](chore-progress-card.md) to see how much of
the whole day’s work is done. Use [Check Row](check-row.md) for a
single item without a departure, such as a shopping list entry.

## Anatomy and spacing

Calendar shows the list inside the event editor. In **Today dialog**, open
the progress button to see the same chores without the unlink actions.
Give each chore a title, an assignee and a time of day when available.
Keep **Unlink** separate from the checkbox
so removing a link never changes completion.

[Check Row](check-row.md) and [List Row](list-row.md) supply the dividers
and touch targets. The list adds a 4px gap between rows.

## Variants and states

- Keep skipped chores aligned with the other checkboxes. Disable the
  checkbox and show **Skipped**. **Unlink** stays available in Calendar.
- After the leave-by time, use List Row with each status in words.
- While saving, show a spinner on the chosen row and pause other changes.
  A refresh keeps the list visible when the current data is still available.
- In **Lost reply and recovery**, tick the chore to simulate a lost reply.
  The retry button resends the same change. **Review** clears the warning
  so you can check the current status before deciding what to do.

## Interaction and accessibility

Press the chore or its detail to toggle it. With a keyboard, focus the
checkbox and press Space. Each **Unlink** button includes the chore and
assignee in its accessible name. Today announces the dialog title on
open and returns focus to the progress button on close.

[Implementation](../../apps/web/src/calendars/components/preparation-items.ts) · [Cases](../../apps/web/test/calendars/components/preparation-items.cases.ts) · [Foundations](foundations.md)
