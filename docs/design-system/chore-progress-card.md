# Chore Progress Card

Show who still has chores to do today and let them check off their own work.

## When to use

Use this card on Today when someone needs both the household count and the
list behind it. In **Mixed chores**, check **Set the table**. The count goes
up once even though Ada and Max share the chore. Each person has a separate
**Pack swim bag** row because each needs to pack a bag.

## When to avoid

Use a [Check Row](check-row.md) for one item in a list and [Progress](progress.md)
for a count without a checklist. For managing assignments or changing a
schedule, link to the task board.

## Anatomy and spacing

Use [Card](card.md) padding of 16px, or 24px on the wall. Leave 4px between
the heading, progress bar and list. On a wall display, the bar sits beside
the count and the assignee beside the chore when space allows.

Keep the rows in place while someone works down the list. Put the status inside the checkbox so tapping “Late” also checks off the chore.

## Variants and states

- **Mixed chores** counts each shared chore once and each individual
  assignment separately. Late chores can still be checked off. Leave skipped and missed chores out of the bar. When no work remains,
  show the breakdown, such as “4 done · 1 skipped · 1 missed”. If every
  chore was skipped or missed, omit the bar.
- **Wall with long titles** shows how the assignee moves below a long
  chore name. Set the toolbar to Wall to try this layout across the gallery.
- **Saving a chore** blocks only the row being saved. Other chores stay available.
- **Read-only with feedback** keeps the last known list visible while a
  refresh is overdue. Try **Retry chores** to make the list editable again.
- **All done** keeps completed rows available for undo. **Empty** omits
  the count and progress bar and keeps the link to the task board.

## Interaction and accessibility

Tap the chore or its assignee, or press Space on a focused checkbox, to
check or uncheck it. The count announces changes. The progress bar repeats
the count visually and stays out of the accessibility tree.

[Implementation](../../apps/web/src/tasks/components/chore-progress-card.ts) · [Cases](../../apps/web/test/tasks/components/chore-progress-card.cases.ts) · [Foundations](foundations.md)
