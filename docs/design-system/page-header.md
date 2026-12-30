# Page Header

Page Header names the current page and keeps its main actions within reach.

## When to use

- Use one Page Header for the page’s main heading. A title alone is enough on a page like Settings.
- Add a subtitle when it helps people tell which view they’re in, such as the date range on Meals.
- Put page-wide actions here. On Lists, creating a list belongs in the header. Renaming one belongs beside that list.

## When to avoid

- Use [Heading](heading.md) for a section within a page and a [Card](card.md) title for one group of content.
- Give a [Dialog](dialog.md) its own title. Keep the page heading in place behind it.

## Anatomy and spacing

The header fills its container and adds no outer margin, padding or border. The page sets the inset. The serif title uses the title scale, with a muted caption 4px below it.

The title and actions sit at opposite ends of the row, centered vertically with at least 12px between them. Actions have an 8px gap. If the group cannot fit beside the title, it moves below as a unit. Individual buttons wrap only when the group needs more than a full row.

## Variants and states

Start with a title. Subtitle and actions are independent. Keep labels short and give at most one [Button](button.md) the primary treatment. When every action is absent, the title has the full row.

Use the narrow presets to check long names, unbroken words and translated actions. Let the header grow vertically so each word and action remains available.

## Interaction and accessibility

The title is the page’s `h1`. Supply an `id` when navigation needs to move focus to it. This gives the heading `tabindex="-1"` so the page can focus it without adding a Tab stop. The page decides when to move focus.

Actions keep their own names and keyboard behavior. Pass them in reading order so keyboard navigation follows the same sequence after wrapping.

[Implementation](../../apps/web/src/components/ui/page-header.ts) · [Cases](../../apps/web/test/components/ui/page-header.cases.ts) · [Foundations](foundations.md)
