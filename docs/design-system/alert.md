# Alert

Keep a message next to the part of the screen it explains, for as long as
someone needs it.

## When to use

If saving a calendar event fails, keep the draft visible, explain what
happened and offer **Try again**. Try **With action** below.

## When to avoid

Put a date error beside the date field. Use [Toast](toast.md) for a passing
confirmation and a [Badge](badge.md) for a short status on one item.

## Anatomy and spacing

The icon lines up with the first line of text. Use a short title only when
it adds information. Give the message 12px of padding and 12px between
icon and text. A single secondary [Button](button.md) can wrap below the
message with an 8px gap.

## Variants and states

- **Info** gives context, such as a school holiday. This is the default.
- **Success** confirms an outcome that should stay visible.
- **Warning** flags a risk, such as a calendar feed that may be out of date.
- **Danger** explains a failure and how to recover.

## Interaction and accessibility

For a message present on page load, leave `live` off. For a new result,
mount the empty live region first, then supply the message. Danger uses
`role="alert"`. Other live messages use `role="status"`. The action sits
outside the announcement and stays reachable by keyboard.

Try **Live message** and press **Save dinner**. Check that the message appears
without taking focus.

[Implementation](../../apps/web/src/components/ui/alert.ts) · [Cases](../../apps/web/test/components/ui/alert.cases.ts) · [Foundations](foundations.md)
