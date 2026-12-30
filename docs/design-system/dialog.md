# Dialog

Let someone finish one task without losing their place on the page.

## When to use

Use a Dialog to rename a list, [add a countdown](../../apps/web/src/countdowns/countdown-settings.ts)
or read event details. Give it a title that names the task. Add a short
description only when it supplies context the title leaves out.

Try **Edit dinner**, change the dinner name, then open **Add recipe**.
Press Escape once to return to the dinner with your edit intact.

## When to avoid

Use [Confirm Dialog](confirm-dialog.md) for a single question with two
choices. Use a [Sheet](sheet.md) for a longer editor with several related
fields. Keep a quick edit in the page when there's room for it. If a
task needs several screens or a link of its own, give it a page.

## Anatomy and spacing

The title, body and actions share 20px side padding. Leave 12px between
items in the body and 8px between [buttons](button.md). Give the footer
at most two actions. Put **Cancel** first and name the primary action,
such as **Save** or **Add recipe**.

Below 40rem the panel spans the bottom of the screen. On wider screens
it sits in the center, normally up to 36rem wide. Its maximum width grows
with wall text. The body scrolls between the title and actions. On very
short screens the actions scroll with the body so fields stay usable.

## Variants and states

- **Form** opens with the current values. Keep edits visible when
  validation fails and explain the correction beside the field.
- **Read-only** starts on the title and offers a single **Close** button.
- **Unsaved changes** shows how an editor can ask before closing. In
  **Edit note**, change the note and choose **Cancel**, then **Keep editing**.
- **Nested** keeps the original task open while a second dialog handles
  a related step. Give each dialog a distinct ID.

## Interaction and accessibility

Opening a form by keyboard focuses the first control. Tapping the trigger
lets someone read the form before bringing up the keyboard. Keep focus
inside the active dialog and return it to the trigger on close.

An outside press, Escape or Back requests dismissal of the top dialog.
Closing never submits the form. Protect unsaved edits in the editor’s
close handler with [Discard Question](../../apps/web/src/components/discard-question.ts).
Choosing **Keep editing** returns to the draft. Reserve
`keepOpenOnOutsidePress` for a decision that cannot wait.

[Implementation](../../apps/web/src/components/ui/dialog.ts) · [Cases](../../apps/web/test/components/ui/dialog.cases.ts) · [Foundations](foundations.md)
