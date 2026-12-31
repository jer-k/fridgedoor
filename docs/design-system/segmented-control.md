# Segmented Control

Let people switch between views of the same content and see which view is active.

## When to use

- **Segmented Control** changes how you see the same content. Show
  groceries in a list or group them by aisle. Show a calendar by day or
  week.
- **Tabs** open separate panels on the same page. Groceries and Errands
  each have their own items and actions.

Try **With tabs**. Choose **By aisle** to regroup the four groceries.
Open **Errands** to see a different list. Return to **Groceries** and
the same four items are still grouped by aisle.

## When to avoid

Use [Tabs](tabs.md) for separate panels even if there are only two. Use a
[Menu](menu.md) for view choices that need longer labels or rarely
change. Choose [Member Picker](member-picker.md) to filter by person or a [Switch](switch.md) to show
or hide chores. Use [Radio Cards](radio-cards.md) for a form choice
that needs a description.

## Anatomy and spacing

The tinted track has 8px corners and no borders or dividers. The
highlight has 6px corners and sits 4px inside the track. The inset
stays tappable. Labels use semibold action text.

At default text size, a single line uses these dimensions.

- **Standard** has a 44px target, a 36px highlight and a 16px label.
- **Compact** has a 36px target, a 28px highlight and a 14px label.
- **Wall** has a 56px target, a 48px highlight and a 22px label.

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

Try the arrow keys on both controls in **With tabs**.

- In **Segmented Control**, arrow keys move and select immediately,
  wrapping at the ends. Left and Right reverse in
  a right-to-left layout. Space selects the focused option.
- In **Tabs**, arrow keys move focus between labels while the current
  panel stays open. Press Enter or Space to open the focused tab.

Give the radio group a name such as “Item order”. Tab enters the enabled
group once and the next Tab leaves it.

Keep the focus ring visible even on the selected option. The checked
radio exposes `aria-checked` and gets an underline in forced colors.
See the [radio group keyboard pattern](https://www.w3.org/WAI/ARIA/apg/patterns/radio/).

[Implementation](../../apps/web/src/components/ui/segmented-control.ts) · [Cases](../../apps/web/test/components/ui/segmented-control.cases.ts) · [Foundations](foundations.md)
