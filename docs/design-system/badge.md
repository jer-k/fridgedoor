# Badge

Show a short status or count beside the item it describes.

## When to use

Mark a chore “Late” or show “12 left” beside a shopping list. Try
**Unbroken label** to see what happens in a narrow column.

## When to avoid

Use [Chips](chips.md) to filter by status, a [Button](button.md) to
open a list and an [Alert](alert.md) to explain how to recover from a
failed sync.

## Anatomy and spacing

The label uses semibold caption text and tabular numbers. Allow 4px above
and below the text and 10px at each end. An optional icon gets 8px at
the leading edge and a 6px gap before the label. Short labels stay
together when they fit. Longer ones can wrap within the available width.

## Variants and states

- **Neutral** for a fact or count, such as “Weekly”.
- **Accent** for progress or success, such as “Done”.
- **Warning** for something that needs attention soon, such as “Late”.
- **Danger** for a failure or urgent problem, such as “Sync failed”.

## Interaction and accessibility

Keep the badge out of the Tab order. The icon is decorative, so the words
must convey the full meaning even when the colors look identical.
Include a unit when the surrounding text leaves a number ambiguous.

[Implementation](../../apps/web/src/components/ui/badge.ts) · [Cases](../../apps/web/test/components/ui/badge.cases.ts) · [Foundations](foundations.md)
