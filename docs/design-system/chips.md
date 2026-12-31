# Chips

Keep a small set of choices visible so someone can make a quick selection.

## When to use

Use **Chips** for a short filter such as chore status. For Today and
Calendar, [Member Picker](member-picker.md) adds household names, colors
and an Everyone option to Chips. Use **MultiChips** when the
choices themselves make multiple selection clear, such as weekdays under
“Repeat on”. Try **Filtering a list**, then compare **Multiple choices**.

## When to avoid

Use a [Switch](switch.md) for “Show chores” and a [Segmented Control](segmented-control.md)
for Day or Week. Use a [checkbox group](checkbox.md) for assignees or any
list where people may wonder whether they can choose several options.
Use a [Badge](badge.md) for a status that people can only read.

## Anatomy and spacing

A standard chip is 36px tall with 10px on either side of the content.
A 28px [Avatar](avatar.md) sits 3px inside the leading border. The tap
area extends 4px above and below the pill to fill the 8px gap between
rows. Whole choices wrap first. A word breaks only when it cannot fit.
Keep the corner radius at half the single-line height when a label wraps
so its first and last lines stay inside the colored background.

On the wall, the face is 44px tall with 20px text and a 36px avatar.
The tap area is 56px tall. Wrapped rows have a 12px gap. Leave at least
6px above and below the group before another control.

## Variants and states

Use at most one icon, avatar or color dot beside the label. A dot can
identify a person whose initials would repeat their name. Keep the name
visible. Show the accepted selection when an update is refused. If a
choice is required, explain the error beside the group.

## Interaction and accessibility

- **Chips** is a radio group. Tab enters once. Arrow keys move and select.
- **MultiChips** is a group of checkboxes. Tab visits each enabled choice
  and Space toggles it. The group can have no selections.

Give the group a name and expand abbreviations or emoji with
`accessibleLabel`. In **Narrow weekdays**, tap between rows and check
that only the intended day changes.

[Implementation](../../apps/web/src/components/ui/chips.ts) · [Cases](../../apps/web/test/components/ui/chips.cases.ts) · [Foundations](foundations.md)
