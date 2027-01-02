# Phase 2 · Household feature switches

[Brief](../household-customization.md) · [Previous](01-settings.md) · [Next](03-pages.md)

**Deliverable.** An administrator can hide Meals throughout the household
from `/settings/features`. Turning it back on restores the exact plans,
recipes and saved placements. Never delete food data or list items.

## Proposed policy

Treat the switch as an app visibility preference. The UI should say
“Hide Meals on all devices. Your recipes and plans will be kept.”
Existing direct HTTP and MCP meal operations remain available, including to
older clients. Explain this in the user guide. If the product needs an access
restriction later, define a separate contract for every meal, dinner and
grocery operation, including in-flight retries.

Use this access matrix for new shared configuration writes in phases 2–6.

| Installation            | Read ordinary settings and shared pages | Change shared configuration                                   |
| ----------------------- | --------------------------------------- | ------------------------------------------------------------- |
| Protected               | Available without a challenge           | Signed-in administrator with deliberate write intent          |
| Demo                    | Available                               | Allowed with deliberate write intent and a sample-data notice |
| Administration disabled | Available                               | Read-only with setup guidance                                 |
| Misconfigured           | Available                               | Denied with configuration guidance                            |

This proposal follows the strict administration path. The
[existing gate](../../apps/server/src/admin/access.ts) distinguishes groups by
identifier and lets some writes through in disabled mode. Explicitly classify
new administrator operations or reuse the correct existing group. Cover all
four modes with direct requests. Never relax member, time zone, Google,
pairing or photo permissions. Opening an ordinary screen must not prompt
for credentials. Offer a deliberate link to `/admin` for sign-in.

## Contract and storage

1. Define a household feature schema and typed operations in
   `packages/domain/src`. Propose `GET /api/household/features` returning
   `{ "version": 0, "meals": true }` and a protected
   `PUT /api/admin/features` accepting `{ "version": 0, "meals": false }`.
   Return the effective saved document at version 1. Reject unknown keys.
   Future switches must survive writes from older clients.
2. Store a single versioned household record in `fridgedoor_household_features`.
   Missing means all existing features are enabled. A failed read is an
   unknown state. Keep the last confirmed value and retry. On a cold start
   defer meal surfaces until known while rendering unrelated screens.
3. Follow the [shared save rules](../household-customization.md#shared-engineering-rules).
   Register a proposed `household_get_features` MCP tool, document the
   credential exclusion for the write, and point meal tool guidance at the
   preference. Include a read, change, identical retry, stale change and
   failed authorization in HTTP evidence.

## App integration

- Add a per-area client, query and shared owner above the routed content
  and [shell](../../apps/web/src/components/app-shell/app-shell.ts). Keep one
  version of availability across navigation, pages and widget selection.
  Subscribe through the existing change service. Recheck on reconnect.
- Use an immediate switch with pending, success, failure and conflict
  feedback. Disable repeated input while saving. If a save loses its
  response, refetch and compare before retrying. Show the saved value on
  failure. The Features screen must remain reachable.
- Suppress the Meals destination and prevent [Meals](../../apps/web/src/pages/meals.ts)
  from mounting on a disabled deep link. Explain the state with a link to
  Today. Preserve the original recipe and date URL so re-enabling works.
- In [Today](../../apps/web/src/pages/today.ts) and its
  [dashboard](../../apps/web/src/today/components/today-dashboard.ts), gate
  the dinner query, retry and outage contribution as well as both render
  paths. Reflow the adjacent countdown. Audit shell refresh and reconnect
  paths for new requests after the switch is off.
- Filter the editor view without dropping the hidden `tonight` entry.
  The [Today API](../displays.md#today-layout-api) expects the full catalog.
  Merge visible edits back while retaining disabled entries. Apply the
  same rule to future page instances and navigation overrides.
- If another device switches Meals off mid-edit, stop new journeys. Let
  the current editor finish, discard or resolve an unconfirmed send. Reuse
  the original request identity. A late response cannot reopen a closed
  editor. After closing, show the disabled state. Preserve independent
  Kitchen timers and groceries already copied to Lists.

## Proof and rollout

Start with the API and default-on read, then ship the consumers before
exposing the switch. An older app can still show Meals. Keep the saved
preference intact during rollback.

Test both stores, simultaneous first writes, missing credentials and
change publication. Extend Today plays with pending, failed and late dinner
reads. Test a hidden dinner plus a reorder, re-enable and verify its size
and slot. In two browser contexts, use a dated recipe, a customized wall,
an untouched Today and a fresh deep link. Verify no new dinner request on
refresh, unrelated list edits still work and all data returns. Exercise the
[lost grocery reply](../../e2e/web/meal-groceries.spec.ts) case. Check
`admin-access`, `meals`, `household-changes` and `outage-display` coverage
against changed files.

**Done when** a single confirmed change reaches connected displays and a
reconnecting display converges without deleting or rewriting meal data.
Leave other switches for later. Each needs its own dependency review,
especially alerts, balances and active timers.
