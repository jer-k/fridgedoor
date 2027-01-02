# Phase 4 · Freeform dashboard editor

[Brief](../household-customization.md) · [Previous](03-pages.md) · [Next](05-navigation.md)

**Deliverable.** An administrator can create a blank page or duplicate an
existing one, arrange interactive widgets freely on a snapping grid, and
choose a scrolling or fit-to-screen canvas. A layout that works on a wall
can have a different phone arrangement without maintaining two copies of
its content.

## Editing journey

1. Enter Edit explicitly. Keep a base revision, a local draft and the
   current preview size. Show the page name, canvas choice, widget library,
   preview, Save and Discard. The viewer keeps using the last saved page.
2. Add a widget and configure its source. For example, select a member
   and day part for Chores or a named list for a list widget. Give each
   instance a stable ID. Allow duplicate kinds with independent options.
   Show the effect of removing an instance on all sizes. Never delete its
   source record.
3. Drag by a handle, resize from an edge or corner and snap on release.
   Show proposed bounds and whether the drop is valid. Preserve the last
   valid arrangement on cancellation, lost capture or an invalid drop.
   Provide single-tap move and resize controls plus keyboard equivalents.
   Escape cancels a gesture before closing the editor. Restore focus to
   the same widget. Allow scrolling from outside the handles.
4. Preview phone, tablet and desktop in portrait and landscape. Indicate
   whether a size is automatic or customized. A preview uses real data
   with mutations disabled. The normal viewer must still support actions
   such as completing a chore, checking a list item and opening an event.
5. Save the complete definition in one conditional write. A dirty draft
   needs a discard decision on close or in-app navigation. Keep it on a
   network error. An external edit offers comparison, reload or saving a
   copy. Never merge conflicting placements silently. A deleted page can
   only be saved as a new page. Keep editing distinct from wall idle time.

## Proposed geometry contract

Use [the page document](03-pages.md#proposed-document). Keep pure validation
and placement rules browser-safe and shared with the server. The current
[DashboardGrid wrapper](../../apps/web/src/components/dashboard-grid.ts)
flows up to two columns. It cannot represent arbitrary x, y and height.
Keep Today working during development. Reuse [DragArea](../../apps/web/src/components/drag-area.ts)
where suitable. If mechanics belong in the headless package, keep household
types outside it and use an app wrapper. Leave Orchard base components intact.

| Usable canvas width | Profile | Columns |
| ------------------- | ------- | ------- |
| Below 600 CSS px    | Phone   | 4       |
| 600–1023 CSS px     | Tablet  | 8       |
| 1024 CSS px and up  | Desktop | 12      |

- Measure the content box after navigation, padding and safe areas.
  Coordinates are zero-based integers. Rectangles use positive column
  and row spans. Adjacent edges may touch. Reject overlap, negative
  positions, duplicate or missing instances and out-of-bounds placements.
  Validate minimum spans per widget and cap row counts and input sizes
  before allocating any grid. Start with a 128-row limit.
- Store one 12-column base layout. For automatic sizes, sort by base row,
  column and stable ID. Scale left and right edges to the target columns,
  round consistently, enforce minimum width and clamp to the grid. Pack
  in reading order at the first free row and column at or after the
  previous start. Preserve height unless the compact renderer needs more.
  Reject a draft if no legal arrangement fits the row limit. Do not write
  generated coordinates back on every resize.
- Editing an individual size first copies its generated positions into
  that override. Editing the base updates only automatic profiles.
  Adding a widget gives it a free slot in every override. Removing it
  removes its placements everywhere. Changing options revalidates every
  size. Resetting one override regenerates only that profile.
- **Scroll** uses a consistent row unit and permits vertical page scrolling.
  **Fit** divides the available height among occupied rows after gaps.
  Never scale down the whole UI. Try a compact presentation, then fall
  back to vertical scrolling with an editor warning if content or controls
  cannot fit. Retain the saved canvas choice. Check 44px touch targets
  and 56px wall targets. The viewer must never trap essential actions
  below a clipped area.
- Reject an occupied drop with an explanation. Offer a free position.
  Show reading and focus order consistent with the rendered positions.
  When a feature is unavailable, omit its widget and retain its saved
  allocation for restoration. Do not persist temporary layout changes.

## Build and verify in order

1. Pure placement, validation and profile transitions. Test exact edges,
   backwards moves, repeated resize cycles, full rows, invalid dimensions,
   row limits, tie breaking and multiple instances. Two half-width widgets
   that each require four phone columns must stack. Resetting the phone
   override must leave tablet and desktop byte-for-byte unchanged.
2. Viewer and editable canvas with handles, tap controls and keyboard.
   Test pointer cancellation, scrolling, resize while dragging, focus after
   reordering and a still-open widget dialog. Bound observers and avoid
   network writes during moves. Check the handoff from preview to viewer.
3. Catalog and options. Reuse School Morning first. Add selected lists and
   dinner as representative interactive and feature-controlled widgets.
   Cover the remaining [Today catalog](../displays.md#today-layout-api)
   before phase 6. Private photos require separate consent design. Do not
   infer permission from screensaver approval.
4. Exercise the full journey on phone and wall. Resize across 599/600 and
   1023/1024, use long translations and enlarged text, verify both engines
   and capture a drag, an accessible move, a conflict and a discard.
   Check relevant household models when moving widget behavior.

**Done when** the same page can be built without dragging, saved once,
reopened on another device and used in both canvas modes. A failed edit
leaves the previous published layout intact.
