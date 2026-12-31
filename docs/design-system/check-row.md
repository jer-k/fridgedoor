# Check Row

Let someone check off an item by tapping anywhere on its label or detail.

## When to use

Use a row for a shopping item or chore when completion is the main action.
In **Move button**, press Milk and then Move. Only the first press should
change the checkmark.

## When to avoid

If pressing the title opens an editor, use a [List Row](list-row.md) with a separate
[Checkbox](checkbox.md). For independent choices in a form, use a checkbox
group. Use a [Switch](switch.md) for an immediate setting.

## Anatomy and spacing

Place the 24px square 12px from the text. Give the control at least 44px
of height, or 56px on the wall. The list supplies dividers. Use `separated`
on the first completed item to add 12px above its divider when unfinished
items come first.

## Variants and states

- Use `detail` for an assignee or time. Use `detailBeside` to keep it
  alongside the title when space allows.
- Use `state` for visible feedback such as “Late” and `stateTone: "warning"`
  when it needs attention.
- **Saving** replaces the square with a spinner while the label stays put.
  Clear `loading` after success or failure. **Skipped** shows an item that
  cannot be changed.

## Interaction and accessibility

Space toggles the focused checkbox. Its default name includes the title
and detail. Loading sets `aria-busy` and supplies “Saving…” as the default
description. Both loading and disabled rows block repeat presses and
leave the Tab order. A trailing [Button](button.md) has its own focus
stop and availability.

[Implementation](../../apps/web/src/components/ui/check-row.ts) · [Cases](../../apps/web/test/components/ui/check-row.cases.ts) · [Foundations](foundations.md)
