# Phase 5 · Navigation, startup and wall idle return

[Brief](../household-customization.md) · [Previous](04-editor.md) · [Next](06-today.md)

**Deliverable.** An administrator chooses a household order containing
built-in and custom pages. The kitchen display can hide entries, open School
Morning and return to it when idle. A phone can keep Calendar as its start
page. Both can still open the same shared page by link.

## Proposed precedence

1. Reference a destination by a closed built-in key or a stable page ID.
   Never persist a label, arbitrary URL, recipe, person filter or administrator
   route as an automatic target. Rename a page without breaking a reference.
2. Start with the current order of Today, Calendar, Tasks, Lists and Meals.
   Reserve Settings as a permanent accessible link. New shared pages are
   discoverable through Pages and by URL. An administrator chooses which
   enter main navigation. Keep at least one way to browse the page list.
3. Apply an optional display order and hidden set. A local reorder keeps
   explicitly ordered entries first and appends new household entries in
   household order. A hidden set affects links only. Resetting clears
   both local choices. Local overrides cannot enable disabled features.
4. Filter deleted pages and unavailable features after ordering. De-duplicate
   references and append Settings exactly once. Keep unavailable references
   in saved preferences during a temporary feature change. Offer overflow
   for long menus. Preserve keyboard access, active state and touch sizes.
5. A valid explicit URL wins over launch settings. A hidden destination
   remains reachable. A deleted page URL shows recovery links. A disabled
   route explains its state. Only automatic targets fall back to Today,
   then the Settings index if necessary. Never bounce through `/` again.

## Proposed storage and API

Keep existing [display preferences](../displays.md#direct-api-access) compatible.
The [launch enum](../../packages/domain/src/displays.ts) only accepts three
values. Do not send a new page ID in that field. One additive design follows.

| Operation                                          | State                                                                                                                                                      |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/navigation`, `PUT /api/admin/navigation` | Versioned household order using the [shared write policy](02-features.md#proposed-policy).                                                                 |
| `GET` and `PUT /api/displays/:id/navigation`       | Independently versioned optional order, hidden keys, launch target and idle target. Null means inherit the corresponding existing behavior.                |
| Protected named display update                     | Include optional navigation edits or provide a companion operation. Check link identity, link revision and the navigation version in the same transaction. |

Store household and display documents independently. A fresh display still
starts on Tasks in standard mode with idle return off. Retain the existing
idle switch and density. An idle target is used only when return is enabled.
When choosing one of the legacy launch values, write the legacy field and
clear any custom launch override together. For custom launches, retain the
last compatible legacy fallback. Older clients writing only legacy fields
must preserve newer settings. Explain the effective choice on refresh.
Make a multi-field save atomic or present independent forms with explicit
save states. Include version conflicts, invalid IDs and duplicate entries
in direct HTTP tests.

Use the current [display access model](../display-pairing.md#access-and-http-contract)
for device preferences. A display UUID is no proof of ownership. Do not
store private information in these records. Pairing and named-display
administration retain their existing checks. Provide MCP tools for public
navigation reads and ordinary display reads and writes. Document exclusions
for credentialed operations. Test old payloads and stale edits after unlink
and replacement.

## App changes

- Add `/settings/navigation` with clear household and this-device sections,
  visible effective order, hide, move, restore and overflow previews. Keep
  startup and idle choices in This display and the paired-display editor.
  Use the same resolver in previews and the live
  [shell](../../apps/web/src/components/app-shell/app-shell.ts). Audit
  [fixed navigation assumptions](../../apps/web/src/styles.css) including
  bottom insets, row counts, focus rings and wall navigation.
- Extend [Home](../../apps/web/src/pages/home.ts) and the
  [display client](../../apps/web/src/displays/services/display-preferences.ts).
  Keep the bounded startup wait, current location check, explicit search
  parameters and last confirmed cache scoped to this installation. Recheck
  missing targets on reconnect. A remote edit affects the next launch,
  without redirecting someone in an active task.
- Update [wall holds](../../apps/web/src/components/app-shell/wall-hold.ts)
  to distinguish page IDs while retaining holds across filter changes.
  Extend [idle return](../../apps/web/src/components/app-shell/wall-idle-return.ts)
  for a configurable target. Never navigate to the current target on a
  loop. Preserve the two-minute default, busy checks, dim clock priority,
  screensaver, wake behavior, timers and Settings exclusions.

## Prove the result

Use table tests for resolution, including every link hidden, a household
reorder, an added page, an unavailable feature, restored availability and
a stale cache. With two browsers, change the household order and verify
that only the wall keeps its override. Reset it, rename the page, then
delete the active launch target. Test startup, browser history, idle
return, held pages and live edits. Check that long names never cover
Settings on a 320px phone. Extend
[Home plays](../../apps/web/test/pages/home.play.test.ts),
[display journeys](../../e2e/web/displays.spec.ts) and
[pairing](../../e2e/web/display-pairing.spec.ts). Review `wall-idle-return`,
`display-pairing`, `admin-access`, `kitchen-timers`, `reminders` and
`outage-display` coverage for affected code.

**Done when** both browsers can recover from a removed destination, use
their chosen layout and always reach Settings. Rolling back the new client
must still leave usable legacy startup preferences.
