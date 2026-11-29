# Pager

`@fridgedoor/carousel/pager` is a browser-only, headless Effect UI component
for swiping through adjacent pages. The consumer owns the absolute page
index and renders each page. The Pager supplies gestures, navigation requests,
motion and accessibility. Its layout stylesheet is optional.

## Usage

In an Effect UI component whose model owns `index`, handle a requested page
by evolving that model to the requested index. The following example assumes
`Message.RequestedDay` does that and `dayLabel(index)` formats the corresponding
date in the user's locale.

```ts
import { Pager } from "@fridgedoor/carousel/pager";
import "@fridgedoor/carousel/pager/styles.css";

// Inside the consumer's view
Pager(h, {
  props: { index: model.index, label: "Calendar", roleDescription: "day pager" },
  onEmit: { RequestedPage: ({ index }) => Message.RequestedDay({ index }) },
  view: (pager) =>
    pager
      .root(h.section)
      .children(
        pager.previous(h.button).children("Previous day"),
        pager.next(h.button).children("Next day"),
        pager
          .viewport(h.div)
          .children(
            pager
              .track(h.div)
              .children(
                pager.pages.map(({ index, page }) =>
                  page(h.article.key(String(index))).children(h.h2(dayLabel(index))),
                ),
              ),
          ),
        pager
          .announcer(h.p)
          .children(pager.announcedIndex === null ? "" : dayLabel(pager.announcedIndex)),
      ),
});
```

Keep the viewport and track mounted as the index changes. Place the track
directly inside the viewport and the page builders directly inside the track.
Key pages by their absolute index so overlapping pages retain their DOM.
For a vertical pager, give the viewport a definite height. A definite
height also allows a horizontal page to contain a vertically scrolling
time grid. Set `touch-action: pan-y pinch-zoom` on that nested scroll
container too, since the browser resolves the panning axis at the nearest
scroll container. Keep viewport and track padding at zero and put page padding
inside each page. Use CSS classes or an inner wrapper to style pages so the
page builder's inline offset is preserved.

## Props and event

| Prop                | Default                 | Meaning                                                                                                                                              |
| ------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index`             | Required                | Controlled safe integer. Negative indices are supported.                                                                                             |
| `min`, `max`        | Unbounded               | Inclusive safe-integer bounds. Supply an index within the bounds.                                                                                    |
| `overscan`          | `1`                     | Number of neighbors to render on either side, clipped to the bounds. Keep at least one for adjacent content to be visible during a swipe and settle. |
| `orientation`       | `"horizontal"`          | Paging axis. Use `"vertical"` for up and down.                                                                                                       |
| `direction`         | Inherited, then `"ltr"` | Explicit `"ltr"` or `"rtl"` overrides the nearest Effect UI Kit `DirectionProvider`. RTL reverses horizontal paging.                                 |
| `distanceThreshold` | `0.25`                  | Fraction of viewport size required for a slow swipe. Range is 0–1.                                                                                   |
| `mouse`             | `false`                 | Enable primary-button mouse drags.                                                                                                                   |
| `wheel`             | `true`                  | Enable paging on the dominant wheel axis.                                                                                                            |
| `keyboard`          | `false`                 | Enable PageUp/PageDown and Alt+Arrow on the Pager root and descendants.                                                                              |
| `label`             | Required                | Accessible name of the Pager region.                                                                                                                 |
| `roleDescription`   | Required                | Localized text for `aria-roledescription`.                                                                                                           |

`RequestedPage` carries `{ index, reason }` with reason `"swipe"`, `"wheel"`,
`"button"`, or `"keyboard"`. Apply the requested index in the consumer's
event handler to accept it, or keep the current index to spring back. An
adjacent change slides from the current visual position, clamped to the
rendered page window so rapid changes keep the viewport covered. Larger
jumps swap immediately.

## Parts and styling

Every part writes its name to `data-part`. Boolean data flags are present
with an empty string when true.

| Part               | Contract                                                                                                                                                                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `root`             | Named region. Sets `data-orientation` and flags `data-swiping`, `data-settling`, `data-at-start`, `data-at-end`. `data-jump` stays present when the latest index change skipped pages.                                                                    |
| `viewport`         | Hosts gesture tracking and clips the moving track. Carries `data-orientation` and the stylesheet hook `data-pager-viewport`.                                                                                                                              |
| `track`            | Translates all rendered pages together.                                                                                                                                                                                                                   |
| `pages`            | Array of `{ index, page }`. Each `page` part has a signed `data-offset` relative to the current index, including offsets beyond ±1 with larger overscan. The current page has `data-current`. Other pages are inert and hidden from assistive technology. |
| `previous`, `next` | Native buttons with `type="button"` and bound-aware `disabled`. Supply accessible text or a label for each.                                                                                                                                               |
| `announcer`        | Polite, atomic status region. Render a localized page label for `announcedIndex`, or empty content when that value is null.                                                                                                                               |

| CSS variable              | Set on | Meaning                                                                                                |
| ------------------------- | ------ | ------------------------------------------------------------------------------------------------------ |
| `--pager-movement`        | Track  | Physical translation as a signed percentage. While settling, this is the target of the CSS transition. |
| `--pager-settle-duration` | Track  | Duration of the transform transition. Faster releases use a shorter duration.                          |
| `--pager-resistance`      | Track  | Edge-resistance progress, from 0 toward 1 as an outward drag increases.                                |
| `--pager-page-offset`     | Page   | Physical placement relative to the current page as a signed percentage.                                |

The stylesheet sets the grid layout, clipping, touch action, and transforms.
Style the controls, page content and visual treatment of the announcer in
the consumer. For a visually hidden announcer, use an accessibility-preserving
clipping style.

## Input and accessibility

- Touch and pen wait for axis lock after 8 pixels of slop. The perpendicular
  axis remains available for native scrolling, and pinch zoom remains
  available. A second touch cancels paging.
- Touch can start on buttons, links and labels. Mouse and pen drags require
  a different starting target. Inputs, selects, textareas, contenteditable,
  existing text selections and `data-swipe-ignore` targets prevent a drag
  from starting with any pointer. A real swipe suppresses its following
  click. A recent flick of at least 0.5 px/ms can page before the distance
  threshold. Bounds damp outward movement.
- Wheel input on the paging axis moves the track live and settles after
  140 ms of idle time. Each burst requests at most one page. Perpendicular
  wheel input extends an active burst without moving the track or preventing
  native scrolling. Ctrl-wheel zoom passes through.
- When enabled, PageUp/PageDown follow index order. Alt+Arrow follows the
  orientation and direction. Editable targets retain their native keyboard
  behavior. Swipes and native buttons work without a keyboard.
- An accepted request announces the new page. Supply the accepted index in
  the same render as the request, as in the example. Later programmatic
  changes are silent. Reduced motion skips the settle transition.
