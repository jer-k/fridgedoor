# Row

Keep related items side by side and let them wrap when space runs out.

## When to use

In the [reminder inbox](../../apps/web/src/reminders/reminder-inbox.ts),
the reminder takes the available space beside **Snooze 10 min** and
**Dismiss**. On a phone the buttons move below the reminder. A second
Row keeps the buttons together while they fit.

Try **Playground** with a longer meal name. The name can wrap while
**Edit** keeps its own width.

## When to avoid

Use [Grid](grid.md) for equal columns or [Stack](stack.md) for a single vertical
sequence. Use [List Row](list-row.md) when pressing the title opens an
item, or [Check Row](check-row.md) when it marks a task done.

## Anatomy and spacing

Row adds no margin, padding or border. The default gap is 8px between
items and between lines, including on the wall. Use the
[spacing scale](foundations.md) to keep related items closer together
than separate groups.

## Variants and states

- **Alignment.** Center items by default. Align to the start beside a
  multiline description, or use the baseline to line up different text sizes.
- **Justification.** Start at the leading edge by default. Use the end for
  trailing actions or place space between two groups to push them apart.
- **Growing content.** Let the first child grow for text before an action,
  or the last child for text after an avatar. When the growing child would
  have less than 7rem (112px at the default text size), the items wrap onto
  separate lines. Long words can break inside the available width.

## Interaction and accessibility

Row adds no focus stop. Keep the children in reading order so keyboard
navigation follows the same sequence after wrapping. Use a [Button](button.md)
for each action. When the items form a list, use a list element and give
each child its own list item.

[Implementation](../../apps/web/src/components/ui/row.ts) · [Cases](../../apps/web/test/components/ui/row.cases.ts) · [Foundations](foundations.md)
