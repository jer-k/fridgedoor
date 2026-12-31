# Member Avatar

Show whose task or calendar event someone is looking at.

## When to use

In the [routine picker](../../apps/web/src/tasks/task-routine.ts), put the
member’s initials beside their name. Try **Beside a name** to see how
the name reads in its own writing direction. Use **Compact** for the owner
in [Agenda](agenda.md) or Up Next.

## When to avoid

For a new profile or a photo, use [Avatar](avatar.md). Member Avatar
takes a household member and shows initials only. Let a button or list
row handle selection.

## Anatomy and spacing

Center the initials in a circle with a 1px border. The background mixes
22% of the member’s color into the surface. The surrounding row supplies
the gap to the name and the full tap target.

## Variants and states

- **Standalone** follows display density, from 44px to 56px on the wall.
- **Compact** follows text size, starting at 28px in standard density.
- **Touch** and **Explicit wall** fix the circle at 44px and 56px respectively.
  Let density choose the size in a routine or streak list.
- **Fallback** shows a question mark for a blank name. An invalid color
  uses the current palette’s accent.

## Interaction and accessibility

The circle has no focus stop. A standalone avatar exposes the full name,
or “Household member” when blank. With a visible name, use the decorative
version so screen readers announce the person once. Two people can share
initials or colors, so keep names visible when choosing between people.

[Implementation](../../apps/web/src/components/member-avatar.ts) · [Cases](../../apps/web/test/components/member-avatar.cases.ts) · [Foundations](foundations.md)
