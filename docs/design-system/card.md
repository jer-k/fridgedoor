# Card

Group content that belongs together, such as tonight’s chores. Give the
group a title when people need to find it by name. Use one card with rows
for a roster so the names and actions line up.

Try **Edit** below, then choose **Compact** to compare the spacing. Use
**Long title** or **Wide action** to check the layout in a narrow column.

## Choosing a container

Use a card for a single group, a section for several related cards and a
list for repeated items. Keep the action on a button or link. Tapping the
card background should leave the screen unchanged.

## Anatomy and spacing

- **Surface.** A card has a surface background, a 1px line border, card
  corners of 16px and 16px of padding at standard density. The surrounding
  layout owns the gap between cards.
- **Heading.** Use the heading type role. Choose its level from the page
  outline. A title also names the region for assistive technology. An
  untitled card groups content without adding a landmark.
- **Action.** Keep it at the trailing edge. Let the title wrap and move the
  action below it when space runs out. Use a specific accessible name for
  icon buttons.
- **Body.** Allow 12px between content groups by default. Separate repeated rows
  with one inset divider. Check the distance between actual tap targets.

## Choosing the spacing

Choose `density: "compact"` for repeated groups that benefit from a shorter
card. It reduces padding to 12px and the gap to 8px. The title, radius,
border and action size stay the same. Buttons have their own size option.
On a wall, both Card variants use 24px padding and a 12px gap.

## Review the extremes

- **Focus title.** Activate the button with the keyboard. Focus lands on
  the heading and its outline remains visible.
- **Unbroken word.** The name wraps inside the border. The action stays reachable.
- **Wide action.** The complete label fits, even below the title.
- **Members in Settings.** The Add member and first Edit buttons have at least
  two spacing units between their tap areas.

[Implementation](../../apps/web/src/components/ui/card.ts) · [Cases](../../apps/web/test/components/ui/card.cases.ts) · [Members test](../../e2e/web/household.spec.ts) · [Foundations](foundations.md)
