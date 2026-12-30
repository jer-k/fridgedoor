# Page

Page puts a header and a series of sections in one column. Its width can follow the available space or stop at a comfortable reading width.

## When to use

- Choose **Full width** for a planner or list that benefits from more room.
- Give multi-field create and edit forms their own route. Choose **Reading width** for a form or instructions. The column stays centered on larger displays.
- Start with a [Page Header](page-header.md). Pass each [Section](section.md) as a separate child so Page can space them evenly.

## When to avoid

- Use a [Card](card.md) for a group within a page, or a [Grid](grid.md) to arrange related items in columns.
- Keep a screen’s existing layout when it needs its own scrolling area or a fixed-height canvas.

## Anatomy and spacing

Page starts flush with its container. It adds no padding or border. Its children share one vertical gap, including the space after the header.

| At the default text size | Standard and compact | Wall  |
| ------------------------ | -------------------- | ----- |
| Outer padding            | 0px                  | 0px   |
| Gap between children     | 24px                 | 32px  |
| Reading width limit      | 672px                | 672px |

The app shell supplies the side gutters, safe areas and space above the header. In standard layouts the shell adds 16–24px at the default text size. On the wall, navigation leaves room above the page.

## Variants and states

`full` is the default. It fills its parent. `reading` caps the column at 42rem. Both shrink to fit a narrow parent.

Omit a section when there is nothing to show. The remaining sections close the gap. Long words can wrap. A wide schedule needs a scrollable region of its own so the heading and other sections stay put.

## Interaction and accessibility

The shell supplies the single `main` landmark. Page adds no landmark or Tab stop. Give the page one `h1` and use `h2` for its sections.

Give a horizontally scrolling region a unique accessible name and make it keyboard reachable. In the wide example, focus the schedule and press the arrow keys to move through it.

[Implementation](../../apps/web/src/components/ui/page.ts) · [Cases](../../apps/web/test/components/ui/page.cases.ts) · [Foundations](foundations.md)
