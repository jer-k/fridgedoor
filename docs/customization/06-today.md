# Phase 6 · Migrate Today safely

[Brief](../household-customization.md) · [Previous](05-navigation.md)

**Deliverable.** Today is an editable household page with a stable `/today`
URL and Restore defaults. A household upgrading with two different wall
layouts retains both. The upgrade must never choose a winning display.

## Inventory before switching readers

Compare [Today](../../apps/web/src/pages/today.ts), its
[dashboard](../../apps/web/src/today/components/today-dashboard.ts), the
[layout editor](../../apps/web/src/displays/components/today-layout-editor.ts)
and [server store](../../apps/server/src/displays/today-layouts.ts). Record
fixtures for the default and customized views in standard and wall modes.
The default view has a distinct header and supporting columns. Simply
copying the default widget array into a grid changes what people see.

| Legacy behavior                             | Required equivalent                                                                                      |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Date, clock, member selection and task view | Preserve `member`, `view`, density, household time zone, day rollover and missing-member recovery.       |
| Weather and countdown                       | Retain provider availability, empty states and next-countdown selection.                                 |
| Up next and agenda                          | Preserve wall-only defaults, event details and the agenda entry when Up next is hidden.                  |
| Departure and checklist                     | Preserve travel times, linked preparation and in-flight checkoffs.                                       |
| Tonight                                     | Preserve the dinner link, date, meal visibility switch and recovery on re-enable.                        |
| Chores and rewards progress                 | Preserve pending writes, undo, member filters and opt-in reward visibility.                              |
| Kitchen timers and announcements            | Keep finished alerts even with controls hidden. Preserve posting visibility and let open dialogs finish. |

## Proposed transition

1. **Add storage first.** Reserve a stable Today ID and a versioned default
   definition in the page store. Seed it once with a transaction or resolve
   the same virtual default until the first write. Never reseed an edited
   page. Keep a permanent Today destination and prevent its deletion until
   a replacement fallback policy exists. Duplicate it like any other page.
2. **Read both representations.** Retain the
   [legacy contract](../displays.md#today-layout-api), rows and MCP tools.
   Resolve `/today` using the table below. Keep the canonical Today page
   ID and the built-in route synonymous in navigation. Explicit links to
   separately saved pages remain independent.
3. **Offer a transition.** In Settings show the effective source for this
   display. On a customized display an administrator can preview the shared
   Today, keep the current layout, adopt shared Today or save the old
   arrangement as a separate named page. Explain which displays change.
   Offer to select the new page for startup separately. Access to a
   display’s configuration does not convey access to any private photos.
4. **Write atomically.** Store a per-display resolution record separately
   from old layout rows. Check the display ID, expected layout revision,
   transition revision and page revision when applicable. For a copied
   page use a stable request and page ID. Create the page and record the
   association atomically. An interrupted retry must recover the same
   page. A stale preview requires rereading before adoption.
5. **Switch editing.** Route shared Today edits through the administrator
   editor and the shared page version. Show the household-wide impact.
   Restore defaults stages a complete new default layout for review.
   Save advances the shared revision. Discard preserves the current layout.
   Display navigation, other pages, hidden feature data and legacy rows
   stay intact.

| State on this display                                       | What opens at `/today`                                                                                           |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| No custom layout or an explicit legacy reset, no transition | Shared Today with the applicable default presentation                                                            |
| Saved custom layout, no transition                          | Existing per-display arrangement until a choice is made                                                          |
| Adopted shared Today                                        | Shared Today, even if an old client subsequently writes a legacy layout                                          |
| Saved a copy                                                | Keep the existing arrangement until the administrator explicitly switches. The copy has its own URL.             |
| Unreadable or unsupported layout                            | Show the last confirmed view or the existing recovery state. Preserve the source and block automatic conversion. |

For legacy conversion, preserve order, hidden state and width. Use stable
instance IDs derived from the source widget IDs within the new page.
Translate standard to half a desktop row and wide to a full row. Stack
on phones, retaining source order. Preview differences before saving.
Keep hidden entries available for restoration, including feature-disabled
ones. Distinguish an absent row, an explicit reset and a decode failure
inside the store. A public default response alone may not distinguish them.
Refuse a lossy conversion of unknown future widgets.

## Compatibility and recovery

- Older clients continue reading and writing their per-display documents.
  They cannot change shared Today. Preserve the optional legacy
  `rewards-progress` entry and unknown stored positions. An unadopted
  display follows its latest legacy save. After adoption, a legacy save
  remains available for recovery and cannot silently reverse adoption.
- Use the existing change stream to invalidate both relevant readers.
  Keep the last confirmed page during a transient outage. Never infer a
  migration decision from a failed request. A late result for one display
  cannot overwrite another display’s choice.
- Roll out the reader after the writer and fixtures pass. Retain the
  previous reader during rollout. If conversion fails, return to the
  previous reader and original rows, retaining new pages and choices for a
  later retry. Never drop old tables or endpoints as part of this phase.
  Document which shared edits older clients cannot display.

## Upgrade rehearsal

Use disposable SQLite and Postgres databases. Seed two distinct custom
layouts, a default browser, a reset, a nine-widget document, unknown data
and malformed data. Capture versions and expected order. Upgrade twice.
Check for duplicate pages, unchanged source rows and identical resolution.
Race adoption against an old client write. Simulate a lost create reply,
a stale shared reset and an unavailable server. Verify rollback, then
upgrade again.

Extend [display HTTP tests](../../apps/server/test/displays/api.test.ts),
[Today plays](../../apps/web/test/pages/today.play.test.ts),
[focus coverage](../../apps/web/test/today/components/today-dashboard-focus.play.test.ts)
and [discard behavior](../../e2e/web/discard-today.spec.ts). Exercise real
wall and phone flows for all three transition choices. Confirm that a
second browser sees a shared edit while a customized display keeps its
local arrangement. Verify timer wake, idle holds, filters, completed chores
and disabled Meals. Review all affected local models and update the
[display guide](../displays.md), MCP documentation and domain map.

**Done when** the household can edit and reset Today, an existing wall
can keep its arrangement indefinitely, and a repeated upgrade or rollback
loses no layout or household data.
