# Radio Cards

Use Radio Cards when someone needs to compare a few options and choose one.

## When to use

Try **Playground** to choose who completes a chore. The line under
“Anyone” explains who gets credit. “Everyone” makes it clear that each
person needs to tick off the chore. Keep the differences visible while
people decide.

## When to avoid

- Use [Select](select.md) for a long list or when space is tight. The [task editor](../../apps/web/src/tasks/components/task-editor.ts)
  uses Select for two short answers to “Who completes it”.
- Use a [Checkbox group](checkbox.md) to pick several assignees.
- Use a [Segmented Control](segmented-control.md) to switch views of the same
  content, such as Day and Week in Calendar.

## Anatomy and spacing

The whole card is a tap target. A 1px border encloses 12px of padding
at the default text size. The 24px radio mark, optional icon and text
sit 12px apart. The detail starts 2px below the label.

When the group is narrower than 16rem, the side padding and inner gaps
halve to leave more room for words. If less than 4rem remains for text,
the label and detail move together below the mark. Try **Inside a card**
with enlarged text.

Cards have equal widths with 8px gaps. When the group has less than
12.5rem per choice, all the cards stack. At the default text size, three
choices need 600px for one row. Give the group the full available width.

## Variants and states

- Start with no selection when the person needs to make an explicit choice.
  Otherwise show the current answer with a filled radio mark and an accent border.
- Add a detail when it explains a consequence. Use an icon alongside a label
  only when it helps people recognize the option.
- Disable an unavailable option individually. If the whole answer is fixed,
  disable the [Field](field.md) and explain why in its hint.
- Put a validation error under the group so the person knows how to fix it.

## Interaction and accessibility

The Field names the group. Each option has its own label and an optional
description. Tab enters the group once. The arrow keys move focus and select,
skipping disabled options and wrapping at either end. Left and Right reverse
in a right-to-left layout. Space selects the focused option. Choosing the
selected card again leaves it selected.

[Implementation](../../apps/web/src/components/ui/radio-cards.ts) · [Cases](../../apps/web/test/components/ui/radio-cards.cases.ts) · [Foundations](foundations.md)
