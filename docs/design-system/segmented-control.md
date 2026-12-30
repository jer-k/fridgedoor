# Segmented Control

Let people switch between views of the same content and see which view is active.

## When to use

Use Segmented Control when the choices fit in a few short labels and
the change takes effect immediately. In [Groceries](../../apps/web/src/lists/shopping-aisles.ts),
**List** and **By aisle** rearrange the same items. In
[Calendar](../../apps/web/src/pages/calendar.ts), **Day** and **Week**
change the time span.

Try **Narrow**. Press the right arrow on Week to select Month on the next row.

## When to avoid

Use Tabs for different panels, such as Groceries and Errands. Choose
[Chips](chips.md) to filter by person or a Switch to show or hide chores.
For a form choice that needs a description, use [Radio Cards](radio-cards.md).
Use a [Button](button.md) for a command like adding a grocery item.

## Anatomy and spacing

The track has a tinted background, 8px corners and 4px of space at
each end. There are no borders or dividers. The selected option has
an accent background and 6px corners. Labels use semibold action text.

| At default text size         | Compact desktop | Standard | Wall |
| ---------------------------- | --------------: | -------: | ---: |
| Minimum target               |            36px |     44px | 56px |
| Single-line highlight height |            36px |     40px | 56px |
| Label size                   |            14px |     16px | 22px |

Adjacent options share a tap boundary. Measure the whole button when
checking the target. Compact sizing applies on large screens with a
fine pointer and no touch input.

## Variants and states

- **Selected.** Keep one option checked. If the screen declines a change,
  keep the previous selection. Try choosing Month in **Refused**.
- **Disabled.** Keep unavailable options visible and dim them. Arrow keys
  skip them. In **Disabled**, the right arrow moves from Week to Day.
- **Narrow.** Wrap whole options before breaking a label. Four or more
  choices split into two groups that can wrap independently. At 320px,
  Calendar shows Agenda, Day and Week above Month and People. Enlarged
  text can add rows. Try **Unbroken word** for a label longer than a row.

## Interaction and accessibility

Give the radio group a name such as “Calendar view”. Tab enters the
enabled group once and the next Tab leaves it. The arrow keys move and
select in reading order, wrapping at the ends. Left and Right reverse
in a right-to-left layout. Space selects the focused option.

Keep the focus ring visible even on the selected option. The checked
radio exposes `aria-checked` and gets an underline in forced colors.
See the [radio group keyboard pattern](https://www.w3.org/WAI/ARIA/apg/patterns/radio/).

[Implementation](../../apps/web/src/components/ui/segmented-control.ts) · [Cases](../../apps/web/test/components/ui/segmented-control.cases.ts) · [Foundations](foundations.md)
