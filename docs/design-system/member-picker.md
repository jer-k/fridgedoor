# Member Picker

Filter a shared view to one household member. Choose **Everyone** to clear the filter.

## When to use

Use Member Picker on [Today](../../apps/web/src/today/components/today-dashboard.ts) and
[Calendar](../../apps/web/src/pages/calendar.ts) when the same view can show
one person or the whole household. Try **Selected member** and switch from
Sam to Noa, then back to Everyone.

## When to avoid

Use a [checkbox group](checkbox.md) to assign a chore to several people.
Use [Chips](chips.md) for a short filter such as chore status. If there’s
nobody to choose, omit the filter unless someone needs to clear an old selection.

## Anatomy and spacing

Everyone comes first. Each person’s chip shows their name and a color dot.
The name identifies the person even when two dots have the same color.
[Chips](chips.md) supplies the border, padding and wrapping. Leave room for
the tap area above and below the group, especially on the wall.

## Variants and states

- **Everyone** clears the filter. **Selected member** shows one active person.
- **Missing selection** shows an old Calendar link to someone who has left.
  No chip is selected. Calendar explains what happened and offers Everyone
  or another member. Today clears the old filter and shows Everyone.
- **Empty household** leaves only Everyone. Wait for the household to load
  before treating it as empty.
- **Narrow long names** shows how names wrap. Compare **Wall density** to
  see the larger touch targets.

## Interaction and accessibility

Tab enters the group once. Arrow keys move focus and select a person.
In **Right to left**, press the left arrow from Everyone to select the
first person. The default accessible name is “Filter by person”.

The screen owns the filter. Apply the member ID from `PickedMember` and
pass it back as `value`. Use `null` for Everyone. Keep the selection in sync
with the results when navigating between Today and Calendar.

[Implementation](../../apps/web/src/members/components/member-picker.ts) · [Cases](../../apps/web/test/members/components/member-picker.cases.ts) · [Foundations](foundations.md)
