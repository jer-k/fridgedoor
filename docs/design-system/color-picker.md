# Color Picker

Choose one color to help people recognize a household member or calendar.

## When to use

Use the picker when adding a [household member](../../apps/web/src/household/components/household-settings.ts)
or [calendar](../../apps/web/src/calendars/components/calendar-settings.ts). Try **Custom color**,
then choose Ocean to see the saved custom swatch disappear.

## When to avoid

To filter chores by person, use [Member Picker](member-picker.md) with a name and color dot.
To identify an assignee, show an [Avatar](avatar.md) beside their name.
Keep the name visible so people can tell similar colors apart.

## Anatomy and spacing

The field supplies its own “Color” label. Eleven named swatches wrap in
rows with 8px gaps. Each target is 44px across, or 56px on a wall. A 2px
border and 4px of padding surround the colored circle. The checkmark scales
with its background so it stays inside the circle when text is enlarged.

The plus [Button](button.md) opens the device’s color chooser. The layout
reserves space for a custom swatch so changing colors keeps the controls
below the picker in place.

## Variants and states

- **Palette color** marks the current swatch with a ring and checkmark.
- **Custom color** adds a checked swatch after Slate when the current color
  falls outside the palette. Choosing a named color removes the extra swatch.
- **Disabled** keeps the selection visible and disables the swatches and
  the plus button together.

## Interaction and accessibility

Tab enters the group at the selected color. Arrow keys move and select,
wrapping at the ends. Each swatch has a spoken name. Tab again to reach
**Choose another color** and press Enter to open the device chooser.
Cancel to keep the current choice.

[Implementation](../../apps/web/src/components/ui/color-picker.ts) · [Cases](../../apps/web/test/components/ui/color-picker.cases.ts) · [Foundations](foundations.md)
