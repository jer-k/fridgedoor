# Ticker

`@fridgedoor/components/ticker` is a headless Effect UI numeric readout for
consumer-controlled dashboard values. It draws the initial value immediately
and animates subsequent changes from the last displayed number.

```ts
import { Ticker } from "@fridgedoor/components/ticker";
import "@fridgedoor/components/ticker/base.css";
import "@fridgedoor/components/ticker/default.css";

Ticker(h, {
  props: {
    value: model.balance,
    locale: "de-DE",
    format: { style: "currency", currency: "EUR" },
    durationMs: 400,
  },
  view: (ticker) => ticker.root(h.p).children("Balance ", ticker.value(h.span)),
});
```

- `value` is a finite number. `locale` and `format` are passed to
  `Intl.NumberFormat` and default to the runtime's locale and decimal
  formatting. An invalid locale uses the runtime locale. Invalid options
  fall back to decimal formatting. Pass an explicit locale when server
  and browser output must match. With no explicit format, transitions
  between integers display whole numbers throughout.
- `durationMs` defaults to 450. Pass 0 for an immediate update. `easing`
  accepts `"ease-out"` (the default) or `"linear"`. `direction` accepts
  `"both"` (the default), `"up"` or `"down"`. Changes outside the chosen
  direction snap to the target. Duration and easing apply when a new animation
  starts. Setting duration to zero or enabling reduced motion stops an
  active animation immediately.
- Place `value(h.span)` inside the `root` part and let it render the text.
  The animated `[data-part="display"]` is hidden from assistive technology
  and carries `data-direction="up"` or `"down"` while it animates. Its
  visually hidden sibling, `[data-part="target"]`, always contains the
  formatted target. Pass `announce: true` to make it a polite live region.
  Announcements contain only the number. Supply nearby label text and
  reserve announcements for infrequent changes. `ticker.text` gives the
  same formatted target for custom markup.
- Both stylesheets are optional. The base stylesheet keeps the number
  together on one line. The default stylesheet adds tabular numerals and
  uses `--fd-ticker-font-size`, `--fd-ticker-font-weight` and
  `--fd-ticker-color`.

# Countdown

`@fridgedoor/components/countdown` is a browser-only, headless Effect UI
component. The consumer supplies a deadline and renders the time remaining.

## Usage

```ts
import { Countdown } from "@fridgedoor/components/countdown";

// In the consumer's view, with the deadline already recorded in its Model.
Countdown(h, {
  props: {
    deadlineMs: model.deadlineMs,
    durationMs: 60_000,
    label: "Kitchen timer",
    completionText: "Kitchen timer finished.",
  },
  view: (countdown) =>
    h.div.children(
      countdown
        .timer(h.p)
        .children(
          countdown.remainingSeconds === null ? "—" : `${countdown.remainingSeconds} s remaining`,
        ),
      countdown.progress?.(h.progress),
      countdown.announcer(h.p),
    ),
});
```

- `deadlineMs` is an absolute Unix timestamp in integer milliseconds. Pass
  `null` for an idle timer. An active timer samples Effect's clock immediately,
  at each remaining-second boundary, and at expiry. A delayed wake samples
  the actual time and catches up in one update. Browsers can throttle timers
  in background tabs, so the completion event may arrive after the deadline.
- `remainingMs` is the exact time remaining at the last sample, clamped to
  zero. `remainingSeconds` rounds up so the display reaches zero at expiry.
  Both are `null` while idle or waiting for the first sample of a deadline.
- `durationMs` is an optional positive integer. With a sample and duration,
  `elapsedFraction` runs from zero to one and `progress` decorates a native
  `<progress>` element. Before the duration's implied start, progress stays
  at zero. Without a sample or duration, the fraction is `null` and the
  `progress` part is absent.
- `completed` becomes true and `onEmit.Completed` receives `{ deadlineMs }`
  the first time the mounted timer observes that it has reached or passed its
  deadline, including a deadline already in the past. The clock subscription
  stops after completion. A new deadline starts a new run. Use a new component
  `key` to replay the same deadline as a new run.
- `timer` adds a named `role="timer"` with live updates off. Mount the
  `announcer` part with no children so its polite status can report the
  optional `completionText` when the timer finishes. Keep the status mounted
  while the timer is running.

The component ships no CSS. Consumers style the text and native progress
element through the `data-part` attributes or their own classes.

# DashboardGrid

`@fridgedoor/components/dashboard-grid` lays out consumer-rendered widgets in
reading order. The consumer owns widget order and requested column spans.

## Usage

```ts
import { DashboardGrid } from "@fridgedoor/components/dashboard-grid";
import "@fridgedoor/components/dashboard-grid/base.css";

// In a consumer's view. The consumer handles RequestedSpan by id and renders
// its own widget content and labels.
DashboardGrid(h, {
  props: { widgets: model.widgets, maxColumns: 4, minColumnWidth: 200, gap: 12 },
  onEmit: { RequestedSpan: ({ id, span }) => Message.RequestedSpan({ id, span }) },
  view: (grid) =>
    grid
      .root(h.section.attr("aria-label", "Workspace dashboard"))
      .children(
        grid.widgets.map(({ id, span, item, narrower, wider, spanStatus }) =>
          item(h.article.key(id)).children(
            renderWidget(id),
            narrower(h.button, `Narrow ${titleFor(id)}`).children("−"),
            wider(h.button, `Widen ${titleFor(id)}`).children("+"),
            spanStatus(h.p).children(`${span} ${span === 1 ? "column" : "columns"}`),
          ),
        ),
      ),
});
```

- Give the root an available inline size and render each keyed `item` as a
  direct child, in the order supplied by `grid.widgets`. Placement flows
  across rows without filling earlier holes, so visual, reading and tab
  order agree. The root and widgets keep the semantics of the elements you
  supply.
- The grid fits as many `minColumnWidth` tracks and `gap`s as its content box
  allows, up to `maxColumns`. Defaults are 200 CSS pixels, 12 CSS pixels and
  4 columns. A narrow or unmeasured container uses one column, even when
  it is narrower than `minColumnWidth`. The root is observed for container
  size changes. If ResizeObserver is unavailable, the grid stays at one column.
- Each widget has a unique `id`, a requested `span` and optional
  `minSpan` and `maxSpan`. Column counts and spans are positive integers.
  The displayed span fits both the widget bounds and the available
  columns. If the maximum or available count is below the minimum, that
  smaller limit wins. The requested span stays intact through reflow.
- Render `narrower` and `wider` on native buttons with widget-specific
  accessible names. The buttons emit `RequestedSpan` with the widget id and
  the next span, one column from the displayed span. The display and
  status update when the consumer sets the new prop. At a bound, the button
  remains focusable with `aria-disabled` and emits nothing. Render
  `spanStatus` next to the controls to describe the current span. A widget's
  status announces changes politely while one of its resize buttons has
  focus. Other statuses stay silent during mount and reflow. Omit all three
  parts in a dashboard with no resize controls.
- For reordering, the workbench fixture composes `DragArea` around the grid
  and applies its item and zone parts to the same keyed widget elements.
  It uses horizontal drop placement with multiple columns and vertical
  drop placement with one column.
  Its separate drag handle leaves the resize buttons and other widget
  controls available. On a drop, the fixture uses `reorder` and passes the
  changed widget order back to the grid.

The base CSS supplies grid mechanics and minimum 44px resize targets.
The root exposes `data-dashboard-grid`, `data-columns`,
`--dashboard-grid-columns` and `--dashboard-grid-gap`. Items expose
`data-dashboard-widget`, `data-span` and `--dashboard-grid-span`. The
resize buttons expose `data-dashboard-resize="narrower"` or `"wider"`.
Allow widget content to shrink or wrap inside its tracks.

Add `@fridgedoor/components/dashboard-grid/default.css` for neutral cards
and resize buttons. Customize the theme with `--fd-dashboard-*` properties
such as `--fd-dashboard-surface`, `--fd-dashboard-border`,
`--fd-dashboard-radius` and `--fd-dashboard-target`. The default theme
inherits the color scheme and uses 56px resize targets under
`data-density="wall"`.

# Pager

`@fridgedoor/components/pager` is a browser-only, headless Effect UI component
for swiping through adjacent pages. The consumer owns the absolute page
index and renders each page. The Pager supplies gestures, navigation requests,
motion and accessibility. Its layout stylesheet is optional.

The package uses the UI subpaths shipped with its `effect` peer (`^4.2.0`).

## Usage

In an Effect UI component whose model owns `index`, handle a requested page
by evolving that model to the requested index. The following example assumes
`Message.RequestedDay` does that and `dayLabel(index)` formats the corresponding
date in the user's locale.

```ts
import { Pager } from "@fridgedoor/components/pager";
import "@fridgedoor/components/pager/base.css";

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
scroll container. Give the scroll container `tabindex="0"` so keyboard users
can focus and scroll it. Keep viewport and track padding at zero and put page padding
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

| Part               | Contract                                                                                                                                                                                                                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `root`             | Named region rendered as `div`, `section`, or `article`. Sets `data-pager-root`, `data-orientation` and flags `data-swiping`, `data-settling`, `data-at-start`, `data-at-end`. `data-jump` stays present when the latest index change skipped pages.                                                      |
| `viewport`         | Hosts gesture tracking and clips the moving track. Carries `data-orientation` and the stylesheet hook `data-pager-viewport`.                                                                                                                                                                              |
| `track`            | Translates all rendered pages together.                                                                                                                                                                                                                                                                   |
| `pages`            | Array of `{ index, page }`. The `page` part accepts `div`, `section`, `article`, or `li` and has a signed `data-offset` relative to the current index, including offsets beyond ±1 with larger overscan. The current page has `data-current`. Other pages are inert and hidden from assistive technology. |
| `previous`, `next` | Native buttons with `type="button"` and bound-aware `disabled`. Supply accessible text or a label for each.                                                                                                                                                                                               |
| `announcer`        | Polite, atomic status region rendered as `div`, `p`, `section`, or `span`. Render a localized page label for `announcedIndex`, or empty content when that value is null.                                                                                                                                  |

| CSS variable              | Set on | Meaning                                                                                                |
| ------------------------- | ------ | ------------------------------------------------------------------------------------------------------ |
| `--pager-movement`        | Track  | Physical translation as a signed percentage. While settling, this is the target of the CSS transition. |
| `--pager-settle-duration` | Track  | Duration of the transform transition. Faster releases use a shorter duration.                          |
| `--pager-resistance`      | Track  | Edge-resistance progress, from 0 toward 1 as an outward drag increases.                                |
| `--pager-page-offset`     | Page   | Physical placement relative to the current page as a signed percentage.                                |

The stylesheet sets the grid layout, clipping, touch action, and transforms.
It allows the viewport to shrink to the block size assigned by a grid or flex parent.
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

# Pull to refresh

`@fridgedoor/components/pull-to-refresh` exports the browser-only,
headless `PullToRefresh` (`PullToRefreshNoDeps` is the same component),
`PullToRefreshProps` and `PullToRefreshEvents`. A downward touch pull from
the top of a scroll region and a native button request the same refresh.

```ts
import { PullToRefresh } from "@fridgedoor/components/pull-to-refresh";
import "@fridgedoor/components/pull-to-refresh/base.css";
import "@fridgedoor/components/pull-to-refresh/default.css"; // Optional theme

// In the view of the component that owns the refresh and presents its result.
PullToRefresh(h, {
  props: { label: "Pantry inventory", refreshing: model.refreshing },
  onEmit: { RequestedRefresh: () => Message.RequestedRefresh() },
  view: (pullToRefresh) =>
    pullToRefresh.root(h.section).children(
      pullToRefresh.refresh(h.button).children("Refresh pantry"),
      pullToRefresh
        .viewport(h.div)
        .style({ blockSize: "20rem" })
        .children(
          pullToRefresh
            .indicator(h.div)
            .children(pullToRefresh.refreshing ? "Refreshing…" : "Pull to refresh"),
          pantryItems,
        ),
      pullToRefresh.announcer(h.p).children(model.status),
    ),
});
```

- In `RequestedRefresh`, set `refreshing` to `true` in the same update
  that starts your refresh. Ignore duplicate requests while the operation
  is running. Set it back to `false` when the operation
  settles. Leave it `false` to decline a request. The event's `reason` is
  `"pull"` or `"button"`. An optional `disabled` prop defaults to `false`.
  Both inputs ignore requests while `refreshing` or `disabled` is true.
- Keep the `viewport` mounted and give it a constrained block size so it
  can scroll independently of the page. Use `overflow-y: auto` or `scroll`
  when supplying your own styles. Its required `label` names the
  focusable region, and `aria-busy` follows `refreshing`. Keep the named
  `refresh` button outside the scroll region and available to keyboard and
  touch users. Space and Enter activate it, and it retains focus while busy.
- Put the optional, decorative `indicator` directly inside the viewport.
  Keep `announcer` mounted outside the busy viewport and render localized
  progress and result text there. The indicator is hidden from assistive
  technology and the announcer is a polite status region.
- `threshold` is the positive vertical finger travel in CSS pixels and
  defaults to `96`. A pull activates after 8 pixels of directional slop.
  The indicator follows a damped offset that reaches
  half that distance at the threshold. The viewport gets `data-pulling`
  during a valid pull, `data-armed` at or above the threshold and
  `data-refreshing` while the parent is busy. The live offset is available
  as `--pull-to-refresh-offset` on the viewport. It updates directly in
  the DOM, and releasing below the threshold clears the gesture.

## Scrolling and mobile browsers

A pull begins with one finger at the top of the region. The first decisive
movement must be downward and more vertical than horizontal. Ordinary
scrolling, wheel input, mouse input, controls, editable fields, text
selections and nested scroll regions keep their own behavior. Add
`data-pull-to-refresh-ignore` to a nested widget that owns its touch input.
Leave a non-interactive area to pull from in lists of buttons or links.
The indicator overlays the top of the list during refresh. Reserve room for
it if the first item must stay visible.

Touch cancellation, a second finger, leaving the top, losing window focus,
hiding the page and unmounting all clear a pull. The component leaves
browser zoom enabled and stops canceling touch movement when a second
finger arrives. A browser can still choose to reserve the gesture or keep
its previously chosen gesture for that touch sequence.

The base stylesheet sets `overscroll-behavior-y: none` on the viewport to
prevent vertical scroll chaining and compete less with native refresh and
bounce. This applies at both scroll boundaries. Page-level gestures on the
document, browser chrome and system-level gestures are outside this
component's scope. Mobile browsers and embedded webviews can start native
scrolling before delivering a cancelable move, or handle zoom and overscroll
themselves. Keep the refresh button available on every device, including
in headless mode. For custom CSS, preserve native pan and pinch behavior,
give the viewport its own scrolling layout and honor reduced motion.
The base stylesheet uses a stationary indicator and no settling transition
under reduced motion. The optional default theme supports `data-theme`
and `data-density` and accepts `--fd-pull-to-refresh-*` color overrides.
See the [Touch Events specification](https://www.w3.org/community/reports/touchevents/CG-FINAL-touch-events-20240704/)
and [MDN's overscroll behavior reference](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/overscroll-behavior).

# IdleDetector

`@fridgedoor/components/idle-detector` exports `IdleDetector`,
`IdleDetectorNoDeps`, `IdleDetectorProps` and `IdleDetectorEvents`. It tracks
inactivity across any number of zones in one instance. Each instance has
its own timer and last activity.

```ts
import { IdleDetector } from "@fridgedoor/components/idle-detector";

IdleDetector(h, {
  props: { idleAfterMs: 60_000, enabled: true, resetKey: model.resetRevision },
  onEmit: {
    BecameIdle: () => BoardMessage.EnteredIdle(),
    Woke: ({ reason }) => BoardMessage.Woke({ reason }),
  },
  view: (idleDetector) =>
    h.div.children(
      idleDetector.zone(h.main).children(board),
      idleDetector.zone(h.aside).children(toolbar),
      h.p.attr("role", "status").children(idleDetector.idle ? "Idle" : "Active"),
    ),
});
```

- `idleAfterMs` is a positive integer in milliseconds. While active, a
  threshold change is measured from the last activity. An idle detector
  stays idle until activity or a reset.
- `enabled` defaults to `true`. Disabling detection cancels the timer and
  detaches listeners. It also clears the idle state silently, so clear any
  consumer state derived from `BecameIdle` when disabling detection.
  Enabling it again starts a fresh active period.
- Change `resetKey` to restart the full interval while enabled. Resetting
  an idle detector emits `Woke` with reason `"reset"`. Activity emits
  `Woke` with reason `"activity"` and restarts detection. Both events fire
  once per transition. Startup and disabling are silent.
- `zone` decorates a consumer-owned HTML element with `data-idle-zone` and
  adds `data-idle` while idle. The part observes key presses, pointer
  presses and movement, touch, wheel, click, input, focus entering the zone
  or a descendant, and captured descendant scrolling. Its passive listeners
  preserve native focus, typing and gestures, and coexist with the
  consumer's own Effect UI mount. Programmatic focus and scrolling also
  count as activity. Keep auto-scrolling content outside the zones if it
  should leave the detector idle.

The timer follows the component's lifetime. Each zone removes its listeners
when removed, and the timer stops when the detector is idle or unmounted.
The first activity wakes an idle detector. During active bursts the
detector records the latest event time locally and uses it to check the
deadline, so pointer movement and scrolling do not dispatch per-event
updates.
Render the state and accessible feedback in the consumer's view using
`idle` and `enabled`. The detector requires no styles.

# Carousel

`@fridgedoor/components/carousel` exports the headless `Carousel`
(`CarouselNoDeps` is the same component), `CarouselProps` and
`CarouselEvents`. The consumer owns the slide index, playback and slide
content. Use stable, unique slide IDs as both Schema data and view keys.
The IDs let the view look up richer content and retain DOM when data is
reordered. `index` is a zero-based position in the current slide array.

## Usage

The consumer below handles `RequestedPhoto` by updating its own index.
Each photo has an ID, source and alternative text.

```ts
import { Carousel } from "@fridgedoor/components/carousel";
import "@fridgedoor/components/carousel/base.css";

Carousel(h, {
  props: {
    slides: photos.map(({ id }) => ({ id })),
    index: model.index,
    label: "Family photos",
    roleDescription: "carousel",
    slideRoleDescription: "photo",
    indicatorsLabel: "Choose a photo",
  },
  onEmit: {
    RequestedIndex: ({ index }) => Message.RequestedPhoto({ index }),
    RequestedRotation: () => undefined,
  },
  view: (carousel) =>
    carousel.root(h.section).children(
      carousel.previous(h.button).children("Previous photo"),
      carousel.next(h.button).children("Next photo"),
      carousel.indicators(h.div).children(
        carousel.tabs.map(({ id, index, indicator }) =>
          indicator(h.button.key(id))
            .attr("aria-label", photos[index].alt)
            .children(String(index + 1)),
        ),
      ),
      carousel
        .viewport(h.div)
        .style({ blockSize: "24rem" })
        .children(
          carousel.track(h.div).children(
            carousel.slides.map(({ id, index, near, slide, panel }) =>
              slide(h.div.key(id))
                .attr("aria-label", photos[index].alt)
                .children(
                  panel(h.div).children(
                    near
                      ? h.img.attrs({ src: photos[index].src, alt: photos[index].alt })
                      : undefined,
                  ),
                ),
            ),
          ),
        ),
      carousel.announcer(h.p).children(photos[carousel.selectedIndex]?.alt),
    ),
});
```

Keep the viewport, track and slide wrappers mounted. Put the track directly
inside the viewport and the slides directly inside the track, in prop order.
Size the wrappers in CSS so lazily mounting the contents does not alter the
snap positions. The supplied layout defaults to one slide per view. Set
slide `flex-basis` to a length, percentage or container-query value to show
several or use variable widths. Give vertical and fade viewports a definite
block size. Keep viewport and track padding and borders at zero, and
apply decorative transforms inside each slide.

With `autoHeight`, let the horizontal viewport take its block size from
the optional stylesheet and give each slide its own intrinsic height.
The existing resize observer picks up content changes, including lazy
images. The viewport follows the tallest intersecting slide during a
drag or settle. Consumers can add a `block-size` transition on the
viewport, which costs layout on each animation frame.

Use tens to low hundreds of slides. Each slide has a DOM wrapper, and both
measurement on resize and position updates on animation frames do work
proportional to the number of slides. For a large photo library, pass a
small sliding window around the current photo, for example in fade mode.
Keep the original photo IDs as keys, pass the selected photo's position
within the window as `index`, and add the window's starting offset to
each requested index. Advance the window and index together. Include the
outgoing photo if it should remain visible during a fade. When the window
moves around the same selected ID, the Carousel keeps that selection
without starting another transition. See the `fade-window` workbench case.

## Props and events

| Prop                                               | Default                              | Meaning                                                                                                                                         |
| -------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `slides`, `index`                                  | Required                             | Array of `{ id: string }` and the controlled slide position. An index past the end displays the last slide. An empty array disables navigation. |
| `align`                                            | `"start"`                            | Align each group to the logical start, center or end of the viewport.                                                                           |
| `containScroll`                                    | `true`                               | Clamp finite stops to the content edges and merge equal stops.                                                                                  |
| `slidesToScroll`                                   | `1`                                  | Maximum number of slides per group, or `"auto"` to fit as many whole slides as possible.                                                        |
| `transition`                                       | `"slide"`                            | Slide the track, or stack the slides and fade via opacity.                                                                                      |
| `loop`                                             | `false`                              | Request wrapping. The effective state is exposed by `data-loop`.                                                                                |
| `autoHeight`                                       | `false`                              | Follow the tallest currently visible slide. Vertical and fade carousels ignore it.                                                              |
| `dragFree`                                         | `false`                              | Let pointer drags glide to a free resting position in slide mode. Fade ignores this option.                                                     |
| `skipSnaps`                                        | `false`                              | When true, limit a release to one snap. Otherwise, a flick can move several snaps. Fade always requests one neighbour.                          |
| `playing`, `interval`, `pauseOnHover`              | `false`, `5000`, `true`              | Controlled autoplay, delay in milliseconds and hover pause.                                                                                     |
| `orientation`, `direction`                         | `"horizontal"`, inherited or `"ltr"` | Use `"vertical"` for up/down. Explicit direction overrides the nearest UI Kit `DirectionProvider`.                                              |
| `mouse`, `wheel`, `keyboard`                       | `false`, `true`, `false`             | Enable primary-button mouse drags, wheel gestures and arrow navigation on the focused root.                                                     |
| `preload`                                          | `1`                                  | Number of slide positions on either side of visible or selected content to mark `near`. Wraps with looping.                                     |
| `label`, `roleDescription`, `slideRoleDescription` | Required                             | Localized accessible name of the region and role descriptions of the region and slides.                                                         |
| `indicatorsLabel`                                  | Optional                             | Localized tablist name. Supply it with indicator markup and render each slide's `panel` as in the example.                                      |
| `playLabel`, `pauseLabel`                          | Optional                             | Localized action labels. Supply both when rendering the rotation button.                                                                        |

`RequestedIndex` carries `{ index, reason }` with reason `"swipe"`,
`"wheel"`, `"button"`, `"keyboard"`, `"indicator"` or `"autoplay"`.
Update the controlled prop in the request handler to accept it. A gesture
springs back if the prop stays unchanged. External index changes settle
from the current visual position. Pointer flicks project recent velocity.
Wheel bursts use their accumulated distance to choose a stop.

With `dragFree`, a pointer release glides with friction and requests the
slide nearest the alignment point when it comes to rest. Accepting the
`"swipe"` request preserves the resting position, even in a later render,
until another navigation request, drag, or layout change supersedes it.
Refusing the request retains the visual position and the controlled index.
A new pointer press catches an active glide. Releasing without dragging
requests the nearest slide at the caught position. A resize during a
glide finishes at the rebased position and requests its nearest slide.
Contained finite tracks rebound at
the content edges. Finite tracks without containment use their outer
aligned stops as edges. Looping tracks glide through the seam. Wheel,
buttons, keyboard navigation, indicators and external selections still snap.
Reduced motion clamps the release without animating the glide.

### Autoplay

`playing` is the consumer's intent, and the consumer can always stop
autoplay by setting it to false. `RequestedRotation` carries
`{ playing, reason }` with reason `"button"` or `"focus"`. Only the user
causes it.

Pressing Pause, or moving keyboard focus into the carousel, stops autoplay
locally and requests `playing: false`. The stop holds even if the consumer
refuses the request or later sets `playing: true`. Keyboard focus latches
even while `playing` is already false, so a later `playing: true` waits for
the user to press Play. Pressing Play clears the stop and requests
`playing: true`. Place the rotation button before the other controls in
tab order.

Reduced motion and the final stop of a non-looping carousel hold rotation
without a request. While `playing` is true and no user stop applies, the
root carries `data-rotation-held="reduced-motion"` or `"end"` (and the
closure's `rotationHeld` matches), for styling a hint. Rotation resumes by
itself when reduced motion turns off, or when navigation or a slide change
leaves the final stop. The rotation button still offers Pause during a hold,
and pressing it latches a user stop as usual. The announcer is polite during
a hold. Manual navigation is immediate under reduced motion.

Hover, a hidden document, a collapsed viewport, dragging, a press that
catches a free glide, and settling
pause silently and begin a fresh interval when the condition clears.

### Rotation countdown

On the next paint after the timer arms, the root exposes
`data-rotation-cycle="a"` or `"b"` and `--carousel-rotation-interval` (for
example, `1000ms`). Both clear when the timer stops. Use `[data-rotation-cycle]`
to select a running countdown. Each fresh interval flips the published cycle.
Re-arms before the same paint share one update, so the animation name always
changes between painted countdowns. The timeout still runs on its original
schedule.

For a decorative bar, place `<div class="rotation-progress" aria-hidden="true"></div>`
directly inside the Carousel root. Two identical keyframes with different
names let CSS restart the animation even when the bar stays mounted.

```css
.rotation-progress {
  block-size: 4px;
  background: currentColor;
  transform: scaleX(0);
  transform-origin: left;
  animation-name: var(--rotation-animation, none);
  animation-duration: var(--carousel-rotation-interval, 0ms);
  animation-timing-function: linear;
  animation-fill-mode: both;
}

[data-rotation-cycle="a"] > .rotation-progress {
  --rotation-animation: fill-a;
}

[data-rotation-cycle="b"] > .rotation-progress {
  --rotation-animation: fill-b;
}

@keyframes fill-a {
  from {
    transform: scaleX(0);
  }
  to {
    transform: scaleX(1);
  }
}

@keyframes fill-b {
  from {
    transform: scaleX(0);
  }
  to {
    transform: scaleX(1);
  }
}
```

For an indicator countdown, use the same animation on the tab with
`aria-selected="true"` under the rotating root.

## Snaps and wrapping

The observer measures existing layout in CSS pixels. Stops use group
boundaries. A fixed group limit is capped by how many slides fit, with
an oversized slide getting its own stop. Each slide maps to the stop of
the group it belongs to. Several groups can share the same contained end
position. Buttons, arrows, indicators and rotation request the first slide
assigned to the destination stop. A consumer can select any slide within a
stop and can preserve that exact selection when measurements change. Fade
always has one stop per slide and ignores slide alignment and grouping.

Slide mode wraps by translating each real slide to its nearest periodic
position relative to the center of the viewport. It moves a slide across
the seam only while that slide is outside the viewport. Track and slide
positions update together during dragging and settling. The track position
is normalized at rest, and the slide DOM stays the same at every wrap.
Wrapping requires at least two viewport lengths of content and enough room
to reposition the widest slide off-screen. Otherwise it uses finite
stops. Consumer CSS gaps are preserved within the track. Use contiguous
slide boxes for continuous image coverage. Fade retains images that are
leaving until their opacity settles. It wraps the controlled index
directly when there is more than one slide.

## Parts and styling

Parts write `data-part`. Boolean data attributes are present with an empty
value when true.

| Part                             | Contract                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `root`                           | Named region rendered as `div`, `section`, or `article`. Carries `data-orientation`, `data-transition`, `data-swiping`, `data-settling`, `data-playing`, `data-at-start`, `data-at-end`, `data-loop` and `data-rotation-held` (`"end"` or `"reduced-motion"` while enabled autoplay is held; absent otherwise).                                 |
| `viewport`, `track`              | Input viewport and moving slide container. The viewport also carries orientation and transition.                                                                                                                                                                                                                                                |
| `slides[].slide`                 | Group rendered as `div` or `section`, with consumer role description and name. Exposes `selected`, `inView` and `near` as booleans in the closure and as `data-selected`, `data-in-view` and `data-near` attributes. Fully off-screen slides are inert and hidden to assistive technology. In fade mode only the selected slide is interactive. |
| `slides[].panel`                 | Inner `tabpanel` rendered as `div` or `section` for each indicator's representative slide when `indicatorsLabel` is supplied. The active tab’s panel has `tabindex="0"`. Place the tablist before the viewport in DOM order so Tab reaches the panel. The group wrapper still carries the slide semantics.                                      |
| `previous`, `next`, `rotation`   | Native buttons. Navigation disables at finite bounds. Supply names for previous and next, and render consumer action text using `carousel.playing` for rotation. `carousel.rotationHeld` names a system hold, or is null.                                                                                                                       |
| `indicators`, `tabs[].indicator` | Named tablist rendered as `div` or `nav` with one native tab per distinct stop. Tabs identify the slides they control and use roving focus. Arrow keys follow orientation and RTL, with Home and End for the first and last tabs.                                                                                                               |
| `announcer`                      | Optional atomic status region rendered as `div`, `p`, `section`, or `span` for a concise consumer-provided message, for example the selected photo’s title. It is the only live region, polite while paused or held and off during playback.                                                                                                    |

| CSS variable                 | Set on     | Meaning                                                                                                                                                                                                                                                 |
| ---------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--carousel-movement`        | Track      | Current physical translation in CSS pixels.                                                                                                                                                                                                             |
| `--carousel-auto-height`     | Viewport   | Local block size in pixels when `data-auto-height` is set.                                                                                                                                                                                              |
| `--carousel-settle-duration` | Fade track | CSS opacity transition duration. The mount sets 260 ms (0 ms while the document is hidden), and the stylesheet disables motion for reduced motion. The fade bookkeeping timer uses the built-in 260 ms duration. This variable is unused in slide mode. |
| `--carousel-loop-offset`     | Slide      | Physical repositioning across the seam in CSS pixels.                                                                                                                                                                                                   |
| `--carousel-fade-progress`   | Slide      | Target opacity in fade mode.                                                                                                                                                                                                                            |

The optional stylesheet clips the viewport, permits perpendicular panning
and pinch zoom, and scopes variables to each track and slide. It allows the
viewport to shrink in both axes when sized by a grid or flex parent. If
supplying your own layout, allow the viewport to shrink, apply movement and
loop offsets on the configured axis, and keep slide boxes measurable.
Avoid adding a CSS transform transition
to the frame-driven slide track. Slide mode settles over 120–260 ms
based on release speed. While settling it updates the track translation
and slide offsets together on animation frames using cached geometry, so
moves across the loop seam stay covered. The frame loop stops at rest.

The workbench includes photo, fade, fade window, responsive card, looping,
RTL, vertical, centered variable-width, synced-thumbnail and nested Pager cases.
See the [WAI-ARIA carousel pattern](https://www.w3.org/WAI/ARIA/apg/patterns/carousel/)
for guidance on names, rotation and indicator controls. The slide loop uses
the same slide-repositioning principle documented by [Embla](https://www.embla-carousel.com/docs/v8/api/options#loop).

# SwipeActions

`@fridgedoor/components/swipe-actions` reveals a row's actions at its logical
inline end. The parent owns `open` and handles `RequestedOpenChange`. The row
stays in place and the consumer supplies the row content, toggle label and
actions.

```ts
import { SwipeActions } from "@fridgedoor/components/swipe-actions";
import "@fridgedoor/components/swipe-actions/base.css";
import "@fridgedoor/components/swipe-actions/default.css";

// Inside the parent's view, with ToggleRequested and Pinned messages.
SwipeActions(h, {
  props: { open: model.open, revealWidth: 96 },
  onEmit: { RequestedOpenChange: ({ open }) => Message.ToggleRequested({ open }) },
  view: (swipeActions) =>
    swipeActions
      .root(h.li)
      .children(
        swipeActions.toggle(h.button).children("Reminder actions"),
        swipeActions
          .viewport(h.div)
          .children(
            swipeActions.content(h.div).children("Water the herbs"),
            swipeActions
              .actions(h.div)
              .children(
                h.button.attr("type", "button").on("click", Message.Pinned()).children("Pin"),
              ),
          ),
      ),
});
```

Keep `toggle` and `viewport` directly inside `root`, and keep `content` and
`actions` directly inside `viewport` in that order. Size `revealWidth` in pixels
to fit the action controls, including their padding. The base stylesheet wraps
the toggle above the row when less than `--swipe-actions-row-size` (default
`16rem`) fits beside it. The tray reserves up to 120px for the row content and
scrolls when open if the controls overflow. The optional default stylesheet uses the
`--fd-swipe-actions-*` custom properties for its colours and typography.

A horizontal touch or pen drag past half the tray width requests the other snap.
Set `mouse: true` to enable mouse dragging. Use `direction` to override the
`DirectionProvider` or the surrounding CSS direction. A row lets vertical touch
gestures scroll the page or can page an enclosing vertical Pager or Carousel.
With nested horizontal viewports the innermost viewport owns horizontal swipes
that start inside it. A cancelled gesture returns to the current snap.

A touch drag can close an open tray from one of its buttons when the actions
fit. Taps still activate the buttons. When the tray overflows, drags starting
there scroll the controls. Swipe from the row content or use the toggle to
close it. Use `data-swipe-ignore` on a control that handles its own gestures.

The toggle is a native button with `aria-controls` and `aria-expanded`. Closed
actions are inert. Escape requests closure from the row, and an accepted close
returns focus to the toggle if focus was in the tray. The `reason` is `swipe`,
`toggle`, or `escape`. Handle action clicks yourself and update `open` if the
chosen action should close the row. The base stylesheet respects reduced motion.

# Lightbox

`@fridgedoor/components/lightbox` exports `Lightbox`, `LightboxNoDeps`,
`LightboxTrigger`, `LightboxProps`, `LightboxSlide` and `LightboxEvents`. The Lightbox composes
the UI Kit Dialog and the Carousel. The consumer controls which photo is
open and renders the thumbnails and full-size images. Import
`@fridgedoor/components/lightbox/base.css` for the optional layout, including
the Carousel styles.

## Usage

The example assumes the consumer accepts `OpenedPhoto` by setting `open`
and `index`, accepts `PagedPhoto` by setting `index`, and accepts
`ClosedPhoto` by clearing `open`. Each photo has a stable ID, natural pixel
dimensions, thumbnail and full-size URLs, and localized alternative text.

```ts
import { Lightbox } from "@fridgedoor/components/lightbox";
import "@fridgedoor/components/lightbox/base.css";

Lightbox(h, {
  props: {
    open: model.open,
    index: model.index,
    slides: photos.map(({ id, width, height }) => ({ id, width, height })),
    label: "Family photos",
    slideRoleDescription: "photo",
    closeLabel: "Close viewer",
    previousLabel: "Previous photo",
    nextLabel: "Next photo",
    zoomInLabel: "Zoom in",
    zoomOutLabel: "Zoom out",
  },
  onEmit: {
    RequestedOpen: ({ index }) => Message.OpenedPhoto({ index }),
    RequestedIndex: ({ index }) => Message.PagedPhoto({ index }),
    RequestedClose: () => Message.ClosedPhoto(),
  },
  view: (lightbox) =>
    h.div.children(
      photos.map(({ id, thumbnail, alt }) =>
        lightbox
          .trigger(id)(h.button.key(id))
          .children(h.img.attrs({ src: thumbnail, alt })),
      ),
      lightbox.root(h.div)?.children(
        lightbox.backdrop(h.div),
        lightbox.popup(h.div).children(
          h.div.children(
            lightbox.close(h.button).children("Close"),
            lightbox.previous(h.button).children("Previous"),
            lightbox.next(h.button).children("Next"),
            lightbox.zoomIn(h.button).children("+"),
            lightbox.zoomOut(h.button).children("−"),
            lightbox
              .announcer(h.p)
              .children(
                lightbox.announcedIndex === null
                  ? ""
                  : photoPosition(lightbox.announcedIndex + 1, photos.length),
              ),
          ),
          lightbox.carousel.root(h.section).children(
            lightbox.carousel.viewport(h.div).children(
              lightbox.carousel.track(h.div).children(
                lightbox.slides.map(({ id, index, near, slide, zoomable }) =>
                  slide(h.div.key(id))
                    .attr("aria-label", photos[index].alt)
                    .children(
                      zoomable(h.div).children(
                        near
                          ? h.img.attrs({ src: photos[index].src, alt: photos[index].alt })
                          : undefined,
                      ),
                    ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
});
```

Render triggers outside the dialog. Keep `popup` and the Carousel wrappers
in the dialog through `root` until the part returns `undefined`. With the
supplied CSS, the popup has two rows, one for controls and the other for
the Carousel. Keep the Carousel track directly inside its viewport and
each `zoomable` directly inside its slide.

### Thumbnails rendered elsewhere

Use `LightboxTrigger` for a thumbnail outside the Lightbox view, for example
in a separate Carousel. Give the Lightbox a unique `id` and use it as
`lightboxId` on each trigger. Draw one external trigger per slide ID.

```ts
LightboxTrigger(h, {
  props: {
    lightboxId: "family-photos",
    slideId: photo.id,
    open: model.open && model.openedFrom?.slideId === photo.id,
    finalFocus: model.index === photoIndex,
  },
  onPress: ({ slideId, method }) => GalleryMessage.PressedThumbnail({ slideId, method }),
}).children(thumbnail);
```

On that message, resolve `slideId` to the current index, open the Lightbox,
and pass `{ slideId, method }` as `openedFrom`. Keep it through the close
animation. Clear it when opening through an in-view trigger or when opening
without a thumbnail. The opening animation uses the pressed thumbnail and
the closing animation uses the external thumbnail for the current slide.
Set `finalFocus` on that thumbnail to return focus there. The original
external trigger is the fallback.

`lightbox.trigger(id)` remains available for thumbnails rendered in its
view. This part handles the request, pressed thumbnail, and focus directly
through the composed Dialog.

## Props and events

| Prop                                                                      | Meaning                                                                                                                                 |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `openedFrom`                                                        | Optional Dialog ID and external thumbnail press used for opening, animating and restoring focus.                                        |
| `open`, `index`                                                           | Controlled visibility and zero-based photo position.                                                                                    |
| `slides`                                                                  | Stable IDs and positive natural pixel sizes as `{ id, width, height }`.                                                                 |
| `maxZoom`                                                                 | Optional maximum scale, at least `1`. The default is natural width divided by fitted width, with a minimum of `2` and a maximum of `4`. |
| `label`                                                                   | Accessible name of the dialog and carousel region.                                                                                      |
| `closeLabel`, `previousLabel`, `nextLabel`, `zoomInLabel`, `zoomOutLabel` | Localized accessible button names.                                                                                                      |
| `slideRoleDescription`, `carouselRoleDescription`                         | Localized descriptions of the slide and carousel roles. The carousel defaults to `"carousel"`.                                          |

`RequestedOpen` supplies the pressed thumbnail's `{ index }`.
`RequestedIndex` has the Carousel's `{ index, reason }` contract.
`RequestedClose` supplies `{ reason }`, one of `"escape"`, `"button"`,
`"backdrop"` or `"swipe"`. Accept requests in the consumer's update.
The consumer may keep the dialog open after a close request. A declined
downward swipe returns the photo to fit.

## Parts and styles

| Part                                                   | DOM and behavior                                                                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `root`                                                 | A `div` in the top layer (ui-kit Dialog's portal) with `data-lightbox-root`. The part returns `undefined` while unmounted.            |
| `backdrop`, `popup`                                    | Dialog backdrop and content with `data-lightbox-backdrop` and `data-lightbox-popup`. The popup carries `data-zoomed` while magnified. |
| `carousel.root`, `carousel.viewport`, `carousel.track` | Carousel region, viewport and track. The viewport adds `data-lightbox-viewport` and is a size container for the fitted photos.        |
| `slides[].slide`, `slides[].zoomable`                  | Carousel group plus the fitted photo wrapper, marked `data-lightbox-photo="<id>"`. Put the full-size image inside the wrapper.        |
| `trigger(id)`                                          | Native button with Dialog trigger and focus restoration semantics. The wrapper's rectangle is the thumbnail used for the transition.  |
| `close`, `previous`, `next`, `zoomIn`, `zoomOut`       | Named native buttons. Navigation and zoom buttons disable at their limits.                                                            |
| `announcer`                                            | The single polite live region. Supply localized position text for `announcedIndex`, or empty text while it is null.                   |

`--lightbox-zoom`, `--lightbox-pan-x` and `--lightbox-pan-y` are local to
the fitted photo wrapper and drive its transform. `--lightbox-dismiss-y`
is the vertical swipe displacement on that wrapper. The root's
`--lightbox-dismiss-progress` runs from `0` to `1` and fades the backdrop.
`data-lightbox-transition` marks `opening` or `closing` on the dialog during
its animation.

## Gestures and accessibility

- In fit mode, horizontal pointer and wheel gestures go to Carousel.
  A downward drag locks to the vertical axis, moves the photo, and fades
  the backdrop. A sufficient distance or flick requests dismissal.
- A second touch cancels any paging gesture and starts focal pinch zoom.
  Double-tap or double-click toggles fit and 2×, up to the zoom limit.
  Ctrl+wheel zooms around the cursor. At image edges, pan limits can keep
  a focal point from following the fingers exactly.
- While zoomed, pointer drags pan and use the same momentum and edge
  resistance as free dragging. Pointer gestures and plain wheel stay in
  the viewer while zoomed. Buttons and arrow keys can still change photos.
  Edge handoff to paging is outside the gesture contract. A photo change
  or close resets zoom and pan.
- Dialog handles modal focus trapping, Escape, and backdrop interaction.
  On close, focus returns to the current photo's trigger if rendered and
  focusable, falling back to the original trigger. Arrow keys page.
  `+`, `-` and `0` zoom in, zoom out, and restore fit. Accepted user
  navigation updates the live region.
- The thumbnail animation uses FLIP with Web Animations. The popup mount
  measures the rendered viewport, image and trigger after Effect UI
  commits the DOM, then animates the image transform with the same
  primitives in Chromium and WebKit. The Dialog holds its exit until the
  animation finishes. If no thumbnail is available, the image fades.
  Reduced motion skips the transition.

## Optional default theme

Import `@fridgedoor/components/<component>/base.css` for layout and
mechanics. Add `@fridgedoor/components/<component>/default.css` for the
neutral theme. Replace `<component>` with `pager`, `carousel` or `lightbox`.
Lightbox’s base stylesheet also includes the Carousel base.

```html
<html lang="en" data-theme="dark" data-density="wall"></html>
```

Set these attributes on the component root or an ancestor. The nearest
setting applies.

| Attribute      | Values             | Default                     |
| -------------- | ------------------ | --------------------------- |
| `data-theme`   | `light`, `dark`    | System color scheme         |
| `data-density` | `standard`, `wall` | Standard, with 44px targets |

Wall density scales the text and uses 56px targets. The Lightbox uses a
dark viewing palette in either color scheme. The default theme uses system
fonts.

Override the `--fd-carousel-*` custom properties on the component or an
ancestor. The main tokens include `--fd-carousel-surface`,
`--fd-carousel-card`, `--fd-carousel-ink`, `--fd-carousel-accent`,
`--fd-carousel-focus`, `--fd-carousel-radius`,
`--fd-carousel-button-radius` and `--fd-carousel-target`. The
`--fd-carousel-viewer-*` tokens style the Lightbox. The calendar default theme
uses the same attributes.

Use `data-part="photo-frame"` on a figure or inner wrapper inside a slide
and `data-part="caption"` on its caption. For a visual indicator, put an
aria-hidden `data-part="dot"` inside the named indicator button. Lightbox
consumers can use `data-part="info"` for a details panel and
`data-part="filmstrip"` for the thumbnail list. Mark its buttons with
`data-part="thumbnail"` and use `aria-current="true"` for the selected photo.

## Workbench photo credits

The workbench bundles these Lorem Picsum photos as WebP at 320px, 1280px and
2400px on the long edge. The files and photo manifest live in the web app's
workbench fixtures. The photos are covered by the
[Unsplash License](https://unsplash.com/license).

- Beach with Dad by [Danielle MacInnes](https://unsplash.com/photos/1DkWWN1dr-s)
- Lake day by [Roberto Nickson](https://unsplash.com/photos/7BjmDICVloE)
- Under the rainbow by [Jared Erondu](https://unsplash.com/photos/j4PaE7E2_Ws)
- The quiet dock by [Ales Krivec](https://unsplash.com/photos/HkTMcmlMOUQ)
- Sunday morning by [Giu Vicente](https://unsplash.com/photos/Bi4szXGcCAM)
- Fresh raspberries by [Glen Carrie](https://unsplash.com/photos/FjjUVn_KHLU)
- The coastal road by [Artur Pokusin](https://unsplash.com/photos/paNkUbhQj3Q)
- Berry picking by [Maja Petric](https://unsplash.com/photos/vGQ49l9I4EE)
- Golden hour by [Jordan McQueen](https://unsplash.com/photos/1vsFPX_DLTM)
- Over the green hills by [Biegun Wschodni](https://unsplash.com/photos/vD3L-rN_qNw)
- Above the pines by [Giovanni Corte](https://unsplash.com/photos/n9SLYuyyZhQ)
- Biscuit by [Yamon Figurs](https://unsplash.com/photos/2zlxFmByClI)
- Last light by [Joshua Hibbert](https://unsplash.com/photos/Pn6iimgM-wo)
- Mountain reflections by [Daniel Roe](https://unsplash.com/photos/lpjb_UMOyx8)

# OverflowGroup

`@fridgedoor/components/overflow-group` fits a leading run of items into a
horizontal row and shows a count for the items that overflow. It measures the
row, the items and the counter on mount and updates the fit as their sizes
change. The consumer supplies the markup, counter wording and visual styling.

```ts
import { OverflowGroup } from "@fridgedoor/components/overflow-group";
import "@fridgedoor/components/overflow-group/base.css";
import "@fridgedoor/components/overflow-group/default.css";

// Inside a consumer view, with labelsById populated for each item ID.
OverflowGroup(h, {
  props: { label: "Hike packing list", items: itemIds, gap: 8 },
  view: (overflowGroup) =>
    overflowGroup.root(h.div.class("packing-list-row")).children(
      overflowGroup.items.map(({ id, item }) =>
        item(h.div.key(id)).children(h.span(labelsById.get(id))),
      ),
      overflowGroup
        .overflow(h.span)
        .children(
          overflowGroup.overflowSizer(h.span).children(`+${itemIds.length}`),
          overflowGroup.overflowLabel(h.span).children(`+${overflowGroup.overflowCount}`),
        ),
      overflowGroup
        .status(h.span)
        .children(
          overflowGroup.overflowCount === 0 ? "" : formatOverflow(overflowGroup.overflowCount),
        ),
    ),
});
```

The optional `base.css` lays out the row and clips content that exceeds it.
Import `default.css` as well for a centered, neutral counter badge. If you
supply your own row layout, clip overflow, use a horizontal non-wrapping
row with non-shrinking items (`flex: none`), and set the column gap from
`--overflow-group-gap`.

Give the root a constrained width, such as a block that fills its grid column.
Add padding on the row itself, such as `.packing-list-row { padding: 4px; }`,
or use an inset focus outline. The padding reserves room for focus outlines
inside the clipping boundary. Keep it large enough for your outline and offset.
Render each item exactly once, in input order, as a direct child of the root.
Use unique, stable item IDs as keys. Place the counter and status after the
items and keep all parts mounted. Use classes or style inner elements to
preserve the geometry on the part builders. The optional `gap` is in CSS pixels
and defaults to zero. Put spacing between parts in `gap` so resizing and
fitting use the same spacing.

The `overflowSizer` sets the fixed width of the counter. Give it enough space
for the widest visual label, for example with a fixed-width inner box or a
representative count in a tabular-number font. The stable width lets the row
settle in one measurement even when the count changes digit lengths. If the
counter itself is wider than the root, the root clips it and the status still
reports the full count. Localize the status text with the visible
`overflowCount` and leave it empty when every item fits.

Overflowed items remain mounted for measurement and retain their local state.
They are hidden from assistive technology and skipped in the tab order. The
visible items keep their natural tab order. When a new fit would hide the
focused item, focus moves to the named group so the next Tab continues from
the start of the row. The status and its initial count are added together
after the first fit. Later changes update the polite live region.

The counter is passive. If items perform actions or offer choices, provide
another way to reach every item outside the clipped row. The packing-list
example gives its row and an **All packing items** disclosure the same
selection state. The disclosure is reachable even when the row only shows its count.

# Marquee

`@fridgedoor/components/marquee` displays a short, left-to-right row of
informational items, such as notices on a wall display. An overflowing row
scrolls back and forth at a steady speed and reverses at each end. Render
the items once, in reading order. Use this component for passive text or
images and place actions outside the viewport. The viewport uses left-to-right
scrolling. Set `dir` on individual items for right-to-left text.

```ts
import { Marquee } from "@fridgedoor/components/marquee";
import "@fridgedoor/components/marquee/base.css";
import "@fridgedoor/components/marquee/default.css";

Marquee(h, {
  props: {
    label: "Community notices",
    pauseLabel: "Pause scrolling",
    resumeLabel: "Resume scrolling",
    speed: 32,
  },
  view: (marquee) =>
    marquee
      .root(h.section)
      .children(
        marquee.toggle(h.button).children(marquee.toggleLabel),
        marquee
          .viewport(h.div)
          .children(
            marquee
              .content(h.ul)
              .style({ display: "flex", gap: "1rem" })
              .children(h.li("Library returns"), h.li("Garden club")),
          ),
      ),
});
```

Render the viewport and button directly inside `root` and put `content`
directly inside the viewport. Set the viewport width through its container and arrange
the content as a single row in your own CSS, for example with `display: flex`
and non-shrinking items. Base CSS provides the native scrolling viewport and
intrinsic content width. If drawing your own styles, use `overflow-x: auto`,
`scroll-behavior: auto`, and keep the native scrollbar usable. Default CSS
adds the shared theme and density tokens. Each part exposes a `data-part`
attribute.

The three label props name the scroll region and the native button in both
states. The optional `speed` is positive CSS pixels per second and defaults
to 32. Keep the toggle visible. It retains focus and reports itself as
unavailable while the row fits or reduced motion is enabled.

Focusing the viewport or interacting with it by keyboard, pointer, or
horizontal wheel pauses playback until the user resumes. Scrolling the
strip through browser search or assistive technology also pauses it.
The native viewport supports
keyboard, scrollbar and touch scrolling while stopped. Reduced motion
keeps the native scrollbar and displays the row at rest. A hidden document
or offscreen viewport suspends playback, and a visible viewport continues
from its current position when playback is enabled. The viewport and strip
are measured again when either resizes.

# Drag and drop

Vendored from [Butch78/effect-ui-dnd at 65579446330173d2889d03e68f43cbbbd3b06d34](https://github.com/Butch78/effect-ui-dnd/tree/65579446330173d2889d03e68f43cbbbd3b06d34), dated 2026-11-26. The original copyright and MIT grant are in [LICENSE-effect-ui-dnd](LICENSE-effect-ui-dnd).

`@fridgedoor/components/dnd` exports `DragArea`, `reorder` and `moveBetween`.

`DragArea` supplies parts for a root, items, handles, nested drop zones, a pointer preview and keyboard announcements. Render sections as plain zones and rows as sortable zones. It emits an item ID, zone ID and placement on drop. Consumers own data changes. The pure `reorder` and `moveBetween` functions cover ordered lists and boards.

Local changes from upstream:

- Switched snapshot imports to Effect 4.2's `effect/ui` exports. Kept the upstream API and used the workspace Effect catalog.
- Lowercased filenames, added declaration JSDoc, moved explanatory comments to declarations, and applied repository lint and formatting. The original tests run with the workspace Vitest and Happy DOM setup.
- Made announcements polite. Cleared capture and temporary listeners on window blur or lost capture and cancelled a pending touch hold if the area became disabled.
- Included clipped drop zones in keyboard navigation and scrolled each selected target into view, with instant scrolling for reduced motion.

The root mount accepts the untagged Effect UI part’s host node as `unknown` and checks it for `HTMLElement` before attaching listeners. Its parameter has a one-line lint exception.

## Composing with Calendar

See the [Paged month](../../apps/web/test/recipes/paged-month.cases.ts),
[Paged week](../../apps/web/test/recipes/paged-week.cases.ts), and
[Draggable week](../../apps/web/test/recipes/draggable-week.cases.ts)
Storybook recipes. The consumer maps Pager's absolute index to a calendar
period and handles navigation requests from both components. For drag and
drop, pass the element builder through DragArea's part and then the calendar
part to retain calendar selection and roving focus attributes. While a
keyboard drag is active, DragArea handles the arrow keys before the grid's
navigation. Use the drop event's item and zone IDs to look up the expanded
occurrence and destination in the consumer.

# FlipClock

`@fridgedoor/components/flip-clock` is a headless Effect UI wall clock. It reads
the browser's wall time at second or minute boundaries. It suspends ticking in
hidden documents, samples immediately when visible again, and skips any
boundaries missed during a delayed wake.

```ts
import { FlipClock } from "@fridgedoor/components/flip-clock";
import "@fridgedoor/components/flip-clock/base.css";
import "@fridgedoor/components/flip-clock/default.css";

FlipClock(h, {
  props: { label: "Kitchen clock", timeZone: "America/Los_Angeles", showSeconds: true },
  view: (clock) =>
    clock
      .root(h.div)
      .children(
        clock.segments.map(({ key, part, type, value }) =>
          part(h.span.key(key)).children(
            type === "digit" ? clock.value(h.span).children(value) : value,
          ),
        ),
      ),
});
```

| Prop          | Default            | Meaning                                                 |
| ------------- | ------------------ | ------------------------------------------------------- |
| `label`       | The formatted time | Optional context before the accessible time.            |
| `locale`      | Browser locale     | A locale understood by `Intl.DateTimeFormat`.           |
| `timeZone`    | Browser time zone  | A time zone understood by `Intl.DateTimeFormat`.        |
| `hour12`      | Locale preference  | Set `true` for 12-hour time or `false` for 00–23 hours. |
| `showSeconds` | `false`            | Include seconds and update at each second boundary.     |

An invalid locale falls back to the browser locale without changing the
time zone. An invalid time zone falls back to the device zone without
changing the locale. The first reading arrives when the browser mounts
the clock in a visible document. Use `clock.text` for a custom plain-text
display. Place any visual copy inside an `aria-hidden` element, since the
`root` already exposes the whole time as a timer with live announcements off.

Render `segments` in order and use their keys to replace digits when they
change. Each changed digit exposes `previous` for custom flips. Updating
format options or resuming the clock clears any outgoing digits. Reduced
motion disables flips. Keep `value` directly inside each digit to use the
provided flip animation.

`base.css` supplies layout and animation. `default.css` adds neutral digit
cards and follows the system color scheme or a `data-theme` ancestor. Set the
clock's font size on `root`. Override `--fd-flip-clock-font`,
`--fd-flip-clock-ink`, `--fd-flip-clock-card`, and `--fd-flip-clock-radius` to
theme the cards. `--fd-flip-clock-flip-duration` defaults to `360ms`.
