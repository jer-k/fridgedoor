# Dialog

Let someone finish one task without losing their place on the page.

## When to use

Use a Dialog for a simple edit such as renaming a list. Give it a
title that names the task. Add a short description
only when it supplies context the title leaves out.

Try **Edit dinner**, change the dinner name, then open **Add recipe**.
Press Escape once to return to the dinner with your edit intact.

## When to avoid

Use [Calendar Details](calendar-details.md) to inspect an event or day.
Use [Confirm Dialog](confirm-dialog.md) for a single question with two
choices. Use an inline control for a change that takes effect immediately.
Give create and edit forms with several fields a dedicated [Page](page.md).

## Anatomy and spacing

The title, body and actions share 20px side padding. Leave 12px between
items in the body and 8px between [buttons](button.md). Give the footer
at most two actions. Put **Cancel** on the left and **Save** or **Add
recipe** on the right. For a destructive decision, put **Delete** on the
left and **Cancel** on the right. Focus **Cancel** in that case.

Below 40rem the panel spans the bottom of the screen. On wider screens
it sits in the center, normally up to 36rem wide. Its maximum width grows
with wall text. Keep the title visible while reading unless it takes more
than half the space above the actions. Then scroll the title with the body
so the full text and actions stay reachable. On very short screens the
actions scroll too so fields stay usable.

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
close handler with [Discard Question](discard-question.md).
Choosing **Keep editing** returns to the draft. Reserve
`keepOpenOnOutsidePress` for a decision that cannot wait.

[Implementation](../../apps/web/src/components/ui/dialog.ts) · [Cases](../../apps/web/test/components/ui/dialog.cases.ts) · [Foundations](foundations.md)
