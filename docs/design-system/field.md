# Field

Give a form control a name, explain what to enter and show how to fix a mistake.

## When to use

Use Field for a single answer, such as **Dinner name**, or a set of
related choices, such as **Cooking days**. Give each input its own label
even when several inputs share a hint.

## When to avoid

Use [Check Row](check-row.md) for a task someone can complete directly
in a list. If a problem affects the whole form, use an [Alert](alert.md)
where people can see it before trying again.

## Anatomy and spacing

Stack the label, control, hint and error with 6px between them. The
control supplies its own border and padding. Field adds neither an outer
border nor a margin.

A [Checkbox](checkbox.md) sits before its label and a [Switch](switch.md) sits after it.
Leave 12px between the text and the control. The first line aligns with
the center of the touch target. A hint or error stays under the words
when the label wraps.

## Variants and states

- **Optional** adds “Optional” beside the label. Hide a label only when
  the surrounding text already makes the question clear.
- **Group** gives related answers a shared heading and guidance. For two
  names, label each input and put “Shown on the wall” on the group.
- **Popup** lets a picker such as Select connect the label to its trigger.
- **Disabled** keeps the label and hint visible. The control can’t be
  edited and Field suppresses its error.
- **Invalid** marks a problem when the hint already explains the fix.
  Supply an error message when someone needs new information.

## Interaction and accessibility

Pass the field to the control that receives focus. Pressing a text input’s
label focuses it. Pressing a checkbox or switch label toggles it once.
Hints and errors describe the control alongside its name. Keep the label
stable when an error appears so people can find the same field again.

[Implementation](../../apps/web/src/components/ui/field.ts) · [Cases](../../apps/web/test/components/ui/field.cases.ts) · [Foundations](foundations.md)
