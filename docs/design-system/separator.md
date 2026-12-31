# Separator

Mark a change of purpose within a group with a thin line.

## When to use

In [Manage displays](../../apps/web/src/displays/components/named-displays.ts), a line
separates the explanation of display settings from the pairing form.
Try **Inside a card** to see how a line can also set a delete action apart
from the details above it.

## When to avoid

Start with space between related items. Use a [Heading](heading.md) when
the next group needs a name, or a [Card](card.md) when it stands on its own.
[List Row](list-row.md) already provides dividers between items.

## Anatomy and spacing

The 1px line uses the shared border color. The parent sets the space on
either side. A label sits between two lines with a 12px gap on each side.
Keep the words short so both lines remain visible.

## Variants and states

- **Horizontal** spans the available width between stacked groups.
- **Vertical** stretches to the height of a single row. Use it when the
  items will stay side by side. A divider can end up alone if the row wraps.
- **With a label** connects two alternatives. The word “or” links
  scanning a recipe and typing it in.

## Interaction and accessibility

A separator is static and adds no keyboard stop. An unlabelled line exposes
its orientation to screen readers. A labelled divider presents the words as
ordinary text so people hear them between the two choices.

[Implementation](../../apps/web/src/components/ui/separator.ts) · [Cases](../../apps/web/test/components/ui/separator.cases.ts) · [Foundations](foundations.md)
