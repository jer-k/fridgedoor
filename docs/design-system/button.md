# Button

Give someone a clear action, such as saving a task or opening an editor.

## When to use

Use a short verb for an action. A familiar symbol can stand alone when
the surrounding heading makes the action clear, such as a plus beside
“Calendars”. Try **Icon-only dialog trigger** below.

## When to avoid

Use a [Switch](switch.md) for an immediate on/off setting, a [Checkbox](checkbox.md)
for a choice in a form and a [Segmented Control](segmented-control.md)
for switching views. Use a plain link for navigation within a sentence.

## Anatomy and spacing

A standard button has a 36px face inside a 44px tap area. Leave 6px
between a glyph and its label. Line up repeated actions at the trailing
edge. Compact buttons use 32px on wide desktops with a fine pointer and
no touch input. Wall buttons use at least 56px.

For a pair of actions, put the secondary action on the left and the
primary action on the right. If one action deletes or discards work,
put it on the left and the safe choice on the right.

## Variants and states

- **Secondary** is the default for everyday actions.
- **Primary** marks the main action. Use only one green button per screen or dialog.
- **Quiet** keeps supporting actions such as Cancel less prominent.
- **Danger** marks a destructive action. Keep the verb visible.
- **Pending** shows a spinner and prevents repeat presses while saving.
  **Disabled** marks an unavailable action.

## Interaction and accessibility

Use a native action for a command and `href` for navigation. A link keeps
the browser’s copy and open-in-new-tab actions. Give icon-only buttons a
specific accessible label such as “Edit Kit”. Keep words visible for the
main action, Save, Cancel, Discard and anything people might have to guess.

Disabled buttons normally leave the Tab order. A pending button can keep
focus and exposes `aria-busy`. Try **Dialog** with the keyboard, then close
it and check that focus returns to the trigger.

[Implementation](../../apps/web/src/components/ui/button.ts) · [Cases](../../apps/web/test/components/ui/button.cases.ts) · [Foundations](foundations.md)
