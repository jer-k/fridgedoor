# Card

Group content that belongs together, such as tonight’s chores. Give the
group a title when people need to find it by name. Use one card with rows
for a roster so the names and actions line up.

Compare the standard and compact cards below. Try **Edit**, then
use **Long title** or **Wide action** to check the layout in a narrow column.

## Choosing a container

Use a card for a single group, a section for several related cards and a
list for repeated items. Keep the action on a button or link. Tapping the
card background should leave the screen unchanged.

## Anatomy and spacing

- **Surface.** Use a 1px line border, 16px corners and no shadow. The
  surrounding layout owns the margin and the gap between cards.
- **Heading.** The title names the region for assistive technology. Choose
  `headingLevel` from the page outline. It defaults to 2 and can go up to 6
  without changing the type style. An untitled card adds no landmark.
- **Action.** A titled card can have one quiet action. Leave 8px between
  the heading and its control. When the control moves below the title,
  it stays at the trailing edge. Give an icon-only Button a specific
  `label`, such as “Add member”.
- **Body.** Each direct child gets the card’s row gap. Group related items
  in a list when they need their own spacing or inset dividers.

## Choosing the spacing

Choose `density: "compact"` for repeated groups that benefit from a shorter
card. The heading, border and action size stay the same. Buttons have
their own size option. On the wall, both densities use the same spacing.

| Card     | Padding | Row gap |
| -------- | ------: | ------: |
| Standard |    16px |    12px |
| Compact  |    12px |     8px |
| Wall     |    24px |    12px |

## Review the extremes

- **Focus title.** Activate the button with the keyboard. Focus lands on
  the heading and its outline remains visible.
- **Unbroken word.** The name wraps inside the border. The action stays reachable.
- **Wide action.** The complete label fits, even below the title.
- **Members in Settings.** The Add member and first Edit buttons have at least
  two spacing units between their tap areas.

[Implementation](../../apps/web/src/components/ui/card.ts) · [Cases](../../apps/web/test/components/ui/card.cases.ts) · [Members test](../../e2e/web/household.spec.ts) · [Foundations](foundations.md)
