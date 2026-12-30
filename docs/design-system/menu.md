# Menu

A Menu puts related actions behind a single button. A checkmark shows the current choice.

## When to use

- Put occasional actions such as Edit, Duplicate and Delete behind More on a [List Row](list-row.md). Include the row name in the button’s accessible label.
- Let someone switch views or change the sort order. Show the current view on the trigger when it helps people understand the page.

## When to avoid

- Keep a frequent action visible as a [Button](button.md). Use [Select](select.md) for a form field.
- Use a [Dialog](dialog.md) for a task that needs more input. A menu action can open it. Use a [Confirm Dialog](confirm-dialog.md) when a mistake would be costly.

## Anatomy and spacing

- Align the popup with the start of its trigger, or the end for a trailing action. Leave 8px to the trigger and viewport edges when space allows.
- The menu grows with its text, from 10em to 20em when space allows. At 28px wall text that gives long labels up to 560px of menu width.
- The surface has a 1px border and a 4px inset at default text size. Items have 8px vertical padding. Horizontal padding and the gap beside an icon share a 12px gutter, capped at 4% of the viewport width so enlarged labels have room.
- Reserve one control-icon column. The checkmark shares the leading column when actions have icons. Otherwise it sits at the end. Changing the selection keeps labels aligned.
- Items are at least 44px high, or 56px on the wall. Long labels wrap and tall menus scroll.

## Variants and states

- Use short verb labels. An optional icon reinforces the action. Keep destructive labels explicit even when they use the danger color. Disabled actions stay visible.
- Group related actions under a heading. Each choice group has its own current value. The menu adds separators between sections. Keep the list one level deep.

## Interaction and accessibility

- Give each item a stable, unique key. If a live update moves the menu during a tap, the original item still receives the tap if it remains available.
- Open with the trigger or an arrow key. Navigate with arrows, Home, End or typing. Enter activates the highlighted item. Picking the current choice again just closes the menu.
- Escape closes the menu and returns focus to the trigger. Tapping outside dismisses it without choosing an item.

[Implementation](../../apps/web/src/components/ui/menu.ts) · [Cases](../../apps/web/test/components/ui/menu.cases.ts) · [Foundations](foundations.md)
