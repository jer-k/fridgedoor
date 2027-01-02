# Phase 1 · Settings routes

[Brief and full route list](../household-customization.md#1-give-each-group-of-settings-a-url) · [Next phase](02-features.md)

**Deliverable.** Replace the long Settings page with an index and all 15
existing destinations. Include Photos on its own. Leave Features, Pages and
Navigation for later phases. This phase uses the current API and editors.

## First change to make

1. Trace [the routes](../../apps/web/src/routes.ts), [app dispatch](../../apps/web/src/app.ts),
   [app shell](../../apps/web/src/components/app-shell/app-shell.ts) and
   [current Settings composition](../../apps/web/src/pages/settings.ts).
   The current page fetches unrelated data and waits up to two seconds to
   keep controls still while cards arrive. Remove that dependency as the
   editors move out.
2. Keep `pages/settings.ts` for the index. Add a typed route and
   `pages/settings/appearance.ts` for `/settings/appearance`. Follow
   [web ownership](../web-architecture.md) for all remaining literal routes.
   Keep queries and existing editors in their owning slices. Share the
   Settings navigation and layout in a component. Use one list of destinations
   for labels, links, grouping and selected state. Use typed route builders.
3. Wire the existing Appearance editor with its display ID, fallback and
   unavailable state. Verify a direct URL, a click, reload, browser Back,
   a theme change and return to Tasks before moving more editors.
   Keep all unmoved editors usable during intermediate commits.

## Navigation and layout

- On a phone, the index lists destinations grouped by household, device
  and information. A detail page has a visible link back to Settings even
  on a fresh deep link. Browser Back follows actual history. On wider
  screens show the same index beside the editor. At the bare index URL
  show a useful overview without mounting an arbitrary editor.
- Reuse [Page](../design-system/page.md), Page Header, Section, Card and
  Button with `href`. Use native links and one main page heading. Give each
  screen a distinct document title. Mark the current child and the Settings
  destination in their respective navigation regions. Keep the selected
  link reachable when the menu is taller than the viewport.
- Preserve `view` and `density=wall` when following Settings links, including
  Admin. Changing width must keep the same URL, mounted editor and draft.
  Restore focus to the relevant link on return and take focus to the new
  heading when appropriate. Unknown children use the app’s missing-page UI.
- Use a shared Settings route predicate for shell selection and
  [wall eligibility](../../apps/web/src/components/app-shell/wall-idle-return.ts).
  Exclude every child from idle return, slideshow and night clock. Keep
  global alerts and monitoring alive. Change the [Tasks shortcut](../../apps/web/src/pages/tasks.ts)
  to open Members. Audit all other Settings links, inline instructions and
  documentation.

## Move the editors in groups

| Group                                                       | Current components and behavior to keep                                                                                                                                                                                    |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Household and Members                                       | Split HouseholdTimeZoneSettings and HouseholdSettings. Keep name editing and guided setup in Admin. Use the existing access mode for local editing. Protected screens link to Admin without triggering a sign-in on entry. |
| Calendars, Countdowns, Weather                              | Mount each editor independently. Preserve calendar permissions, live updates, time zone fallback and provider availability. Explain an unavailable feature if its editor would otherwise leave a blank page.               |
| Rewards and Allowances                                      | Keep RecognitionSettings and RewardsSettings together. Allowances gets its own route. Preserve date, member, locale and review semantics.                                                                                  |
| This display, Appearance, Dim clock, Reminders, Screensaver | Scope reads and keys to the browser installation. Preserve storage failure, retry and conflict behavior. Link Screensaver to Photos.                                                                                       |
| Paired displays                                             | PairingSettings stays on the display. Link to protected named-display management in Admin. Preserve pending code lifetimes, unlink behavior and storage requirements.                                                      |
| Photos                                                      | Use the three paths below.                                                                                                                                                                                                 |
| About                                                       | Move the connection, database and app version here. Do not fetch health solely to draw the index.                                                                                                                          |

**Photos.** The [household library](../household-photos.md) can be managed
from Admin when supported. The paired wall uses WallSettings for approval,
offline consent, stop and revocation. PrivatePhotoSettings manages a
[browser-only collection](../displays.md#use-private-photos-on-this-browser).
Link back to screensaver timing. Explain availability when neither source
is offered. Never request a protected library read while listing settings.
Keep uncertain access distinct from a confirmed denial. Preserve cleanup on
revocation even if the user never visits Photos. Recheck approval after a
screensaver revision change. Leaving a local import review must release
pending files and previews.

## Prove the split

- Update [scene](../../apps/web/test/pages/settings.scene.test.ts) and
  [play](../../apps/web/test/pages/settings.play.test.ts) coverage. Map
  card deadlines to the underlying outcomes before retiring obsolete
  assertions. An unrelated slow read must never move a target, close a
  dialog, discard input or block another editor. Check inactive queries
  never start. Keep app-wide prerequisites such as household time zone.
- Extend [the loading journey](../../e2e/web/settings-loading.spec.ts).
  Delay a calendar response, navigate away, open Appearance and change a
  setting before releasing the response. Verify the late result cannot
  disturb the active screen. Exercise a narrow Photos deep link and a
  wide selected sidebar. Check Back, reload and live resizing.
- Search browser tests for both `/settings` and navigation by accessible
  name. Keep a real index journey and route other feature tests to their
  destinations. Cover protected, disabled, demo and misconfigured access,
  missing browser storage, pairing and the private photo flows. Check
  [admin](../../e2e/web/admin-auth.spec.ts), [pairing](../../e2e/web/display-pairing.spec.ts),
  [albums](../../e2e/web/household-photos.spec.ts) and
  [screensaver](../../e2e/web/display-screensaver.spec.ts) explicitly.
- Exercise nested routes in the wall idle harness. Check coverage for
  `wall-idle-return`, `admin-access`, `display-pairing`, `members-time-zone`,
  `reminders` and affected shell dependencies against the actual diff.
  Follow the [shared verification steps](../household-customization.md#verification-for-each-delivery).

**Done when** all 15 destinations survive deep linking and reload, the
index stays usable during outages, and every current setting still has a
working path with its original permissions.
