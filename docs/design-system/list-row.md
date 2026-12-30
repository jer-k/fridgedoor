# List Row

Show one item in a list, with a title and room for a detail, a status
or a separate action.

## When to use

Use a plain row to show a meal and its time. Make the row pressable
when opening the item is the main action. A checkbox on the left can
complete a chore while the title opens its details.

## When to avoid

Use [Check Row](check-row.md) when tapping the title should check off
the item. Use a [Card](card.md) for a group of related items or for
content that needs its own heading and actions.

## Anatomy and spacing

Put List Row inside List. The list adds no outer padding. A surrounding
Card supplies the inset. A 1px divider separates adjacent rows.

- Allow at least 44px of height per row, or 56px on the wall.
- Leave 8px between the leading item, text and trailing item, and 4px
  between the title and detail.
- Each row adds 4px above and below its content. The first and last
  rows drop the padding at the outside edges.

## Variants and states

A title can stand alone. Add a time or assignee as the detail. Place
an [Avatar](avatar.md), [Icon](icon.md) or [Checkbox](checkbox.md)
before the title. Use a [Badge](badge.md) for status or one
[Button](button.md) for a separate action at the end. Wide actions
wrap below the leading item and text so they can use the full row width.

## Interaction and accessibility

A pressable row with no trailing content shows a chevron. It is part
of the same tap target as the title.

In **Pressable**, try the title, checkbox and Move button in turn.
Each activates independently. With a row action, tapping the detail,
empty space or a static badge also activates the title. Without a row
action, only the controls respond.

Give each row a stable key. The title names its button and the detail
describes it. Include the item name in the accessible label of a repeated
action. If a row opens a dialog, pass its button ID as the dialog trigger
so focus returns to the row.

[Implementation](../../apps/web/src/components/ui/list-row.ts) · [Cases](../../apps/web/test/components/ui/list-row.cases.ts) · [Foundations](foundations.md)
