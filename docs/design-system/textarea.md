# Textarea

Let someone write a note, set of instructions or other value that can span
more than one line.

## When to use

Use Textarea inside a [Field](field.md) when line breaks are meaningful or the
entry needs room to grow. Try **Pasted list** for groceries or **Long method** for recipe
instructions. Start with enough rows to suggest the expected answer without making an
empty form feel longer than it is.

## When to avoid

Use [Input](input.md) for a name, title, search or any value that should remain
on one line. Use separate Fields for structured information instead of asking
someone to format several facts in one box. A simple note can live in a
[Dialog](dialog.md), but a multi-field create or edit flow belongs on its own
page.

## Anatomy and spacing

Textarea fills its Field and uses the same type, border, corners and horizontal
padding as Input. Standard fields use 8px vertical and 16px horizontal padding.
Wall fields use 10px and 24px respectively. It has no resize handle. The `rows` option sets the initial
height and defaults to three rows. The box grows with its content until it
reaches 12 lines or half of the available viewport above the keyboard, then
scrolls within that height.

Long words and pasted links wrap before they can widen a page. A short box lets
the page scroll normally. Once the box has overflow, vertical scrolling stays
inside it at the beginning and end so a wheel gesture does not move the page.

## Variants and states

- Empty and filled fields share the same frame. Keep the Field label visible
  and use a short placeholder only when an example helps.
- Hint and error text belong to Field. The error also marks the box invalid.
- Read-only keeps the value selectable and uses the tinted surface. Disabled
  is dimmed, skipped by Tab and cannot be edited.
- Optional is visible beside the Field label. Use `required` when the browser
  must block an empty form submission.
- Use `maxLength` for a real content limit, not to make a layout fit. The
  browser stops additional typing and pasting at the limit.

Try **One row**, **Grown** and **Pasted list** to compare the initial, growing
and capped heights. Use **Max length** to try the native limit.

## Interaction and accessibility

Field supplies the visible label, hint, error and disabled state. Textarea
sends each edit, including line breaks, immediately to the model. It detects
the writing direction from the value, keeps sentence capitalization and
spelling help enabled and uses the browser's native multiline keyboard
behavior.

Let the box grow instead of adding a manual resize affordance. Do not intercept
Enter because it inserts a line break. Keep a submit action outside the box and
make required or length errors specific enough to fix.

[Implementation](../../apps/web/src/components/ui/textarea.ts) · [Cases](../../apps/web/test/components/ui/textarea.cases.ts) · [Foundations](foundations.md)
