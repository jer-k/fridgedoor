# Heading

Give a group of content a short name people can find by scanning or
navigating by heading.

## When to use

Use Heading for a standalone group such as “Saved meals”. Choose its
level from the page outline and its size from the space it needs in the
visual hierarchy. Two headings can share a level and look different.

## When to avoid

Let PageHeader supply the page title. Give a [Card](card.md) or
[Section](section.md) its own title so the component can name its region and align any action.
Use a [Field](field.md) label to name a form control.

## Anatomy and spacing

Heading uses Fraunces with a line height of 1.2. It adds no margin,
padding or border. Set the gap on the surrounding Stack or Row. When an
action sits beside a heading, let the heading grow and wrap. Long words
can break to keep the action within reach.

## Variants and states

- **Heading** is the default size for a group within a section. It is
  20px in standard density and 28–36px on a wall.
- **Subtitle** gives a major section more prominence. It is 24px in
  standard density and 34–43px on a wall.

Changing the size keeps the same heading level. Try both sizes in
Playground, then switch the toolbar to Wall.

## Interaction and accessibility

Start with the page’s single h1. Use h2 for its sections and h3 for a
group inside one of those sections. Continue in order through h6 when
the content needs that depth. Return to h2 for the next main section.

Give a heading a unique `id` when it names another element through
`aria-labelledby` or when code needs to move focus there. This adds
`tabindex="-1"` so the heading can receive focus without adding a Tab
stop. In Gallery, tab to **Jump to Groceries** and press Enter. The
heading gets a 3px focus outline with a 2px offset.

[Implementation](../../apps/web/src/components/ui/heading.ts) · [Cases](../../apps/web/test/components/ui/heading.cases.ts) · [Foundations](foundations.md)
