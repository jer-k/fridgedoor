# Confirm Dialog

Ask one question before someone makes a change that’s hard to undo.

## When to use

Before [removing a household member](../../apps/web/src/household/components/household-settings.ts),
name the person and explain what happens to their tasks. For unsaved edits,
use [Discard Question](discard-question.md)
so **Keep editing** takes people back to their draft.

Try **Delete recipe** below. The question names the recipe and explains
what stays on the meal plan.

## When to avoid

Let people check off a chore or change a filter in one tap. Use a [Dialog](dialog.md)
when someone needs to fill out a form or choose among several options.
Use an [Alert](alert.md) to explain a problem that needs no decision.

## Anatomy and spacing

Write the title as a question. Use the message to explain the consequence.
Give the two [buttons](button.md) an 8px gap. Put **Delete recipe** on
the left and **Cancel** on the right. For an ordinary confirmation, put
**Cancel** on the left and the primary action on the right. Keep that
order when the buttons stack. Name the action so people know what
they’re agreeing to.

The panel has 20px side padding. It sits at the bottom on phones and
centers on wider screens. Its usual maximum width is 28rem and grows with
wall text. Long actions wrap onto separate lines.

## Variants and states

- **Danger** is the default for removing or discarding something.
- **Primary** suits a decision that preserves the data, such as moving
  completed chores to history.
- **Pending** shows progress and blocks cancellation and repeat submissions.
- **Failed work and retry** keeps the question open, announces the error
  and lets someone retry or cancel.

## Interaction and accessibility

Focus starts on the safe choice. Clicking or tapping outside, pressing Escape
or using Back cancels the question without taking the action. In **Over
another dialog**, tap outside once to return to the editor with its draft
intact. While the action is pending, the question stays open.

Focus returns to the trigger when possible. If the action removes that
trigger, move focus to a useful place such as the next row. The component
can fall back to a surviving container when nothing else takes focus.

[Implementation](../../apps/web/src/components/ui/confirm-dialog.ts) · [Cases](../../apps/web/test/components/ui/confirm-dialog.cases.ts) · [Foundations](foundations.md)
