# Section

Give related cards or lists a shared heading so people can find the right group on a page.

## When to use

In [Settings](../../apps/web/src/pages/settings.ts), **Shared** groups changes
that affect the household, such as editing members. **This device** groups
choices for the current display, such as its appearance.

Compare the titles for **Leftovers** and **Lists** in the gallery. Then try
**Long title** to see where the action goes on a phone.

## When to avoid

Use a [Card](card.md) when the content belongs inside one bordered surface.
Use a [Heading](heading.md) for a standalone title. Give the page itself
a [Page Header](page-header.md).

## Anatomy and spacing

Section adds no margin, padding, border or background. The surrounding
[Page](page.md) or [Stack](stack.md) sets the distance between sections.

- The header reserves at least 44px in standard layouts and 56px on the
  wall. This keeps neighboring titles aligned when only one has a button.
- A detail sits 4px below the title. The action sits 12px beside the text
  or wraps below it with an 8px gap.
- The first card starts 12px below the header. Cards sit 16px apart.

## Variants and states

Start with a short title. Add a detail to summarize the group, such as
the number of saved recipes. Use a [Button](button.md) beside the title
for a group action like adding a recipe. Keep actions for a single item
on its own card.

In **Completed chores**, the button shows or hides a list. Keep the count
in the detail so the heading stays “Chores”. The example owns the expanded
state. In **Right to left**, the action sits to the left of the heading.

## Interaction and accessibility

The title names the section’s region. It defaults to a level 2 heading.
Choose levels 2 through 6 to follow the page outline. The subtitle size
stays the same at every level. Under a level 2 section, use level 3 for
card titles. Only interactive children receive keyboard focus. For a disclosure, set
`expanded` on the button and point `controls` at the list’s ID. Enter or
Space toggles the list while focus stays on the button.

[Implementation](../../apps/web/src/components/ui/section.ts) · [Cases](../../apps/web/test/components/ui/section.cases.ts) · [Foundations](foundations.md)
