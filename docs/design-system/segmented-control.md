# Segmented control

Use a segmented control to **switch views of the same content**. It keeps
all the choices visible and shows which one is active.

On the [Lists page](../../apps/web/src/pages/lists.ts), Groceries and Errands
are tabs. They open different lists. Inside Groceries, [List and By aisle](../../apps/web/src/lists/shopping-aisles.ts)
are segments. They rearrange the same groceries. **Add items** is a button
because it changes the contents of the list.

With **Three options** selected, focus Week and press the right arrow to
choose Month. Press again to wrap to Day. Try **Narrow** at wall density
or **Refused** to see what happens when the screen declines a change.

## Anatomy and spacing

- **Group.** Give the group a short name such as “Calendar view”. One
  `tint` background, a `control` radius and no dividers tie the choices together.
- **Tap area.** Reserve the current control target in both dimensions.
  Let adjacent options share an edge so the space around each label responds to taps.
- **Selected surface.** Use `accent`, `on-accent` and the `inner` radius.
  At standard density the 40px highlight sits inside a 44px tap area.
- **Label.** Center short, parallel labels in semibold `text-action` type so people
  can scan the choices. Use `muted` for unselected labels at rest.

The [density scale](../../apps/web/src/components/orchard.css) sets the minimum
target to 44px in standard mode and 56px on a wall. The
[theme](../../apps/web/src/components/ui/theme.css) supplies the spacing,
type, colors and corners. Measure the button when checking the target.
The highlight can be smaller than its hit area.

## Selection and focus

- **Selected.** Show the value accepted by the screen. If the screen declines
  a change, leave the previous option checked. Expose the selection through
  `aria-checked` and underline it in forced colors.
- **Focused.** Show the focus ring even on the selected option. Tabbing into
  an enabled group visits one radio. The next Tab moves out of the group.
- **Changing the view.** Tap an option to choose it. Space selects the focused
  option. Arrow keys move and select in option order, wrapping at the ends.
  A visual line break leaves that order intact.
- **Disabled.** Keep the option in place, dim it and skip it during arrow
  navigation. A disabled option cannot change the view.

The keyboard model follows the [WAI-ARIA radio group pattern](https://www.w3.org/WAI/ARIA/apg/patterns/radio/)
for a group outside an ARIA toolbar.

## When space runs out

Move complete options to another row before breaking a label. Let a label
wrap if it needs more space than a whole row. Keep all options in reading
order and preserve the minimum target size.

- **[Calendar](../../apps/web/src/pages/calendar.ts) at 320px.** At wall
  density with default text, Agenda, Day and Week share the first row. Month
  and People share the second. The [app layout test](../../e2e/web/household.spec.ts)
  checks for 56px targets.
- **Five options at 200% text.** More rows are fine. At 320px each word
  stays inside its button and the right arrow moves from Week to Month.
  See the [browser layout test](../../e2e/web/components/ui/layout.spec.ts).
- **Disabled and refused choices.** One option stays checked. Arrow keys
  skip disabled options. In **Refused**, choosing Month leaves Week selected.
  See the [semantics](../../apps/web/test/components/ui/segmented-control.scene.test.ts)
  and [interaction tests](../../apps/web/test/components/ui/segmented-control.play.test.ts).
- **Forced colors and long words.** Check that focus and selection remain
  distinguishable. Try **Unbroken word** and check that the label wraps
  inside the group without horizontal page scrolling.

[Implementation](../../apps/web/src/components/ui/segmented-control.ts) · [Examples](../../apps/web/test/components/ui/segmented-control.cases.ts) · [Foundations](foundations.md)
