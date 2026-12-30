# Page

Page puts a header and a series of sections in one column. Its width can follow the available space or stop at a comfortable reading width.

## When to use

- Choose **Full width** for a planner or list that benefits from more room.
- Choose **Reading width** for a settings form or instructions. The column stays centered on larger displays.
- Start with a [Page Header](page-header.md). Pass each section as a separate child so Page can space them evenly.

## When to avoid

- Use a [Card](card.md) for a group within a page, or a [Grid](grid.md) to arrange related items in columns.
- Keep a screen’s existing layout when it needs its own scrolling area or a fixed-height canvas. Check the shell’s spacing before adopting Page.

## Anatomy and spacing

Page adds 1rem of top padding and no side padding, bottom padding or border. Its children share one vertical gap, including the space after the header.

| At the default text size | Standard and compact | Wall  |
| ------------------------ | -------------------- | ----- |
| Top padding              | 16px                 | 16px  |
| Gap between children     | 24px                 | 32px  |
| Reading width limit      | 672px                | 672px |

The app shell supplies the side gutters and safe areas. It also adds 16–24px above the content in standard layouts. Nesting Page directly there would add the two top insets together. The examples show Page’s own spacing in isolation.

## Variants and states

`full` is the default. It fills its parent. `reading` caps the column at 42rem. Both shrink to fit a narrow parent.

Omit a section when there is nothing to show. The remaining sections close the gap. Long words can wrap. A wide schedule needs a scrollable region of its own so the heading and other sections stay put.

## Interaction and accessibility

The shell supplies the single `main` landmark. Page adds no landmark or Tab stop. Give the page one `h1` and use `h2` for its sections.

Give a horizontally scrolling region a unique accessible name and make it keyboard reachable. In the wide example, focus the schedule and press the arrow keys to move through it.

[Implementation](../../apps/web/src/components/ui/page.ts) · [Cases](../../apps/web/test/components/ui/page.cases.ts) · [Foundations](foundations.md)
