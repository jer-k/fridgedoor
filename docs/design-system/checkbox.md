# Checkbox

Let someone include or exclude a choice and see what they have selected.

## When to use

Use a single box for “Remind me the night before” in a form. Use a
checkbox group for assignees so people can tell at a glance that they
can select several names. Compare **Inline layout** and **Stacked layout**.

## When to avoid

Use a [Switch](switch.md) when a setting takes effect immediately. Use [Check Row](check-row.md)
to complete a whole list item. For exactly one choice, use
[Radio Cards](radio-cards.md) or a Select. For a quick person filter, consider [Member Picker](member-picker.md).

## Anatomy and spacing

The 24px square has a 1.5px border and a centered 16px checkmark. The
mark scales with the square even when wall labels grow. The tap area
extends to 44px, or 56px on a wall. Leave room around the square so
pressing its edge never activates another control. A long label wraps
beside the square, which stays aligned with the first line.

## Variants and states

Groups stack by default. Use `layout: "inline"` for short, related choices.
Whole options wrap to the next line as space runs out. Editing a label
leaves the chosen layout intact.

Use an error message to explain what needs fixing. A checked box can
still have an error. Disable a single option when only that choice is
unavailable, or disable the Field to apply it to the whole group.

## Interaction and accessibility

A visible Field label and the box both toggle the value. Give a standalone
box a specific accessible label, such as “Done, buy milk”. Tab visits each
enabled box. Space toggles the focused box. Try **Refused update** to see
how the checkmark follows the value accepted by the screen.

[Implementation](../../apps/web/src/components/ui/checkbox.ts) · [Cases](../../apps/web/test/components/ui/checkbox.cases.ts) · [Foundations](foundations.md)
