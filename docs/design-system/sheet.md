# Sheet

Open a panel from the edge of the screen to work through details while keeping your place on the page.

## When to use

Use a Sheet for a task that needs several related controls. In the
[task editor](../../apps/web/src/tasks/task-editor.ts), people can name a
task, choose assignees and set a schedule without leaving their list.

Try **Editor** and open **Edit swim lesson**. Clear **What to bring**
and choose **Save**. The field shows what to fix and your other edits
stay in place.

## When to avoid

Use a [Dialog](dialog.md) for a brief task like renaming a list, or a
[Confirm Dialog](confirm-dialog.md) for one decision. Use a
[Popover](popover.md) when a small setting belongs beside its trigger.
If people need a link to the work or several steps of navigation, use a
[Page](page.md).

## Anatomy and spacing

Below 40rem, the panel opens from the bottom and uses up to 90% of the
available height. On wider screens it opens from the right, or the left
in a right-to-left layout, and is up to 28rem wide.

The header, body and footer share 20px side padding. Leave 12px between
body items and between footer buttons. Keep the title short. On short
screens the description is available to screen readers but hidden visually,
so put essential instructions in the body.

## Variants and states

- **Event details** has two actions. **Content only** relies on the
  header’s Close button. Add a footer only when there’s an action to take.
- **Long content** scrolls between the title and actions. When very little
  height remains, the actions scroll with the content.
- **Saving** shows how to prevent dismissal during a write. Choose
  **Finish saving** to enable Close again.
- **Discard question** opens a confirmation on close. Choose **Keep editing**
  to return to the draft.

## Interaction and accessibility

Keyboard focus starts on the title by default. Editors can focus the first
field. Keep focus in the active panel and return it to the opener on close.

Close, Escape, an outside press or a swipe toward the opening edge requests
dismissal. Handle unsaved changes the same way for every route out.
Keep the Close button available for anyone who cannot swipe. In
**Nested dialog**, Escape closes the top dialog first.

[Implementation](../../apps/web/src/components/ui/sheet.ts) · [Cases](../../apps/web/test/components/ui/sheet.cases.ts) · [Foundations](foundations.md)
