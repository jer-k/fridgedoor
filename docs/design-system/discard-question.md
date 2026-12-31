# Discard Question

Protect a draft when someone tries to leave an editor by accident.

## When to use

Use Discard Question when closing an editor would lose someone’s work.
For example, [Calendar Details](calendar-details.md) asks before closing
a changed travel time.

In **Gallery**, choose **Edit unsaved name**. Tap outside the editor or
press Escape, then choose **Keep editing**. The draft is still there.

## When to avoid

Close an unchanged editor immediately. Respect an explicit **Cancel** or
**Discard** without asking twice. While a save is in progress, wait for
the result. To delete a saved item, use [Confirm Dialog](confirm-dialog.md)
and name the item.

## Anatomy and spacing

Discard Question uses [Confirm Dialog](confirm-dialog.md) for the title,
message and two actions. The panel has 20px side padding and an 8px gap
between buttons. It sits at the bottom on phones and centers on wider screens.

Keep the question mounted inside the [Dialog](dialog.md) throughout the
edit so it can remember which field had focus. The editor decides when
the draft has changed.

## Variants and states

- **Unsaved changes** puts **Discard** on the left and **Keep editing**
  on the right.
- **Save unconfirmed** asks **Close without retrying?** and replaces
  **Discard** with **Close anyway**. The change may already be saved.
  Use this when a request lost its reply and closing would give up the
  chance to retry, as in [list templates](../../apps/web/src/lists/components/list-templates-dialog.ts).

## Interaction and accessibility

Focus starts on **Keep editing**. Choosing it, pressing Escape or tapping
outside the question returns to the draft. **Discard** and **Close anyway**
close both layers and return focus to the editor’s opener. Closing cannot
undo a save that reached the server.

[Implementation](../../apps/web/src/components/discard-question.ts) · [Cases](../../apps/web/test/components/discard-question.cases.ts) · [Foundations](foundations.md)
