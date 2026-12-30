# Toolbar

Keep the controls that change one view together above that view.

## When to use

Use Toolbar above a calendar or task board when people need to move through
its range, return to today and change how that same content is shown. Try
**Start and end** to compare the date controls with the view switch, then
**Wrap at 320px** to see the groups move onto separate lines.

## When to avoid

Put the page title and its main create action in a
[Page Header](page-header.md). Use [Tabs](tabs.md) to open distinct panels and
[Segmented Control](segmented-control.md) for one compact choice by itself.
Use [Row](row.md) when the children are content rather than a named set of
controls.

## Anatomy and spacing

Toolbar fills its container and adds no margin, padding, border or background.
Its examples use a dashed border only to mark the 320px test width.

The start and end groups each wrap their own controls with an 8px gap. The
groups sit at opposite edges with 12px between them. When both groups no longer
fit on one line, the end group moves below intact before its own controls wrap.
With no start group, the end group stays at the logical end.

Keep short, related controls together. A date navigator belongs in the start
group. Put a view switch or view-local action in the end group. If an action
uses the primary treatment, keep every other action quiet.

## Variants and states

- **Start only** suits one sequence such as Previous, Today and Next.
- **Start and end** separates movement from controls that change the view.
- **End only** aligns a single trailing group without adding an empty wrapper.
- **Conditional entries** can be absent. Give later controls stable keys so
  focus stays with the same control when an earlier one appears.
- **Right to left** reverses the logical edges while preserving reading order.

Toolbar does not define disabled, pending or selected states. Its Button,
Segmented Control and other children own those states.

## Interaction and accessibility

Give every Toolbar a short label that identifies the view it changes, such as
“Calendar view”. It is exposed as a named group. Each child keeps its ordinary
Tab stop and keyboard behavior.

Toolbar deliberately does not use the ARIA `toolbar` role because it does not
provide one shared arrow-key interaction or a roving Tab stop. Arrow keys work
inside a nested Segmented Control while Tab moves between the other controls.
Keep start and end entries in reading order so keyboard navigation remains
predictable after wrapping.

[Implementation](../../apps/web/src/components/ui/toolbar.ts) · [Cases](../../apps/web/test/components/ui/toolbar.cases.ts) · [Foundations](foundations.md)
