# Household customization

**Product brief and delivery plan · Updated 1 January 2027**

**Start here.** This branch contains the plan. All six phases still need
implementation. Start with [Settings routes](customization/01-settings.md).
Each phase should ship independently. The [implementation handoff](#implementation-handoff)
covers setup, shared contracts and how to verify a phase.

A household administrator builds **School Morning** on a phone. The kitchen
wall opens it at startup with the weather, departure checklist, two
children’s chores and the day’s agenda. Someone checks off a chore on the
wall. The same page on the phone updates, even though the phone opens
Calendar by default.

The household stops planning dinners in Fridgedoor. An administrator turns
off Meals once. It disappears from every device. Months later, turning it
back on restores recipes, plans and dinner widgets where people left them.

## Delivery sequence

| Phase | Implementation guide                                  | What a household can do after delivery                                |
| ----- | ----------------------------------------------------- | --------------------------------------------------------------------- |
| 1     | [Settings routes](customization/01-settings.md)       | Open Photos or any other settings screen directly.                    |
| 2     | [Feature switches](customization/02-features.md)      | Hide Meals everywhere and bring it back intact.                       |
| 3     | [Shared pages](customization/03-pages.md)             | Create School Morning from a preset and use it on two devices.        |
| 4     | [Freeform editor](customization/04-editor.md)         | Build a page from scratch and fine-tune each screen size.             |
| 5     | [Navigation and home](customization/05-navigation.md) | Configure the kitchen wall independently of the family phone.         |
| 6     | [Today migration](customization/06-today.md)          | Edit Today as a shared page while preserving earlier display layouts. |

## Decisions

| What                | Who controls it                              | What changes                                                                                                    |
| ------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Features            | Household administrator                      | Availability across the household. Turning a feature off preserves its data and saved placements.               |
| Pages               | Household administrator                      | Any device can open the same page by URL. Today starts as an editable page with a restore-defaults action.      |
| Navigation          | Household defaults with per-device overrides | Built-in destinations and shared pages can appear together, in a chosen order. Settings always stays reachable. |
| Display preferences | Each browser installation                    | Start page, wall idle destination, appearance and density can differ between devices.                           |
| Widget actions      | Anyone who can perform the underlying action | Checking a chore or editing a list updates shared data. These actions grant no permission to edit the page.     |

A device can hide a navigation link while keeping the destination available
by URL. It cannot restore a feature the household has turned off. Removing a
widget changes just that page. A member filter selects whose information to
show and carries no sign-in or privacy guarantee.

## 1. Give each group of settings a URL

Replace the [single Settings screen](../apps/web/src/pages/settings.ts) with
an index at `/settings`. On phones, open the selected screen with a way back
to the index. On wider screens, keep the index beside the selected screen.
Use the same URLs at every width. Reuse the existing editors and Orchard
components. Add links for later phases only when their screens work.

| Destination     | Proposed route                              | Contents                                                          |
| --------------- | ------------------------------------------- | ----------------------------------------------------------------- |
| Household       | `/settings/household`                       | Name, time zone and access to guided setup                        |
| Members         | `/settings/members`                         | Household members                                                 |
| Calendars       | `/settings/calendars`                       | Calendars, subscriptions and publishing permissions               |
| Rewards         | `/settings/rewards`                         | Recognition, star review and rewards                              |
| Allowances      | `/settings/allowances`                      | Rates, bonuses and payments                                       |
| Countdowns      | `/settings/countdowns`                      | Shared countdowns                                                 |
| Weather         | `/settings/weather`                         | Location and provider availability                                |
| Photos          | `/settings/photos`                          | Household albums, wall approval and photos on this browser        |
| Paired displays | `/settings/displays`                        | Pair this browser and manage named displays                       |
| This display    | `/settings/display`                         | Start page, density and idle return for this browser              |
| Appearance      | `/settings/appearance`                      | Theme and palette                                                 |
| Reminders       | `/settings/reminders`                       | Alerts and quiet hours                                            |
| Screensaver     | `/settings/screensaver`                     | Enable playback, set idle time and slide interval, link to Photos |
| Dim clock       | `/settings/night-schedule`                  | Night schedule                                                    |
| About           | `/settings/about`                           | Connection and version                                            |
| Features        | `/settings/features`                        | Household switches, starting with Meals in phase 2                |
| Pages           | `/settings/pages` and `/settings/pages/:id` | Manage pages and open the editor in phases 3–4                    |
| Navigation      | `/settings/navigation`                      | Shared order and device overrides in phase 5                      |

### Photos has its own entry

From **Photos**, an administrator can reach [household library management](household-photos.md)
to upload display copies, organize albums and assign them to paired walls.
On the wall, someone can approve or stop an assigned album and choose
offline playback without signing in as an administrator. Keep the
[browser-only collection](displays.md#use-private-photos-on-this-browser)
separate. Importing local photos never uploads them.

Respect each installation’s capabilities and the existing approval, expiry
and revocation rules. Keep private album details, codes and photos out of
URLs and shared page definitions. A shared Photos widget would need its own
playback decision before shipping. Screensaver approval alone should never
expose photos on a shared page.

### First implementation

1. Add the index and one end-to-end route for Appearance in the
   [router](../apps/web/src/routes.ts) and [app](../apps/web/src/app.ts).
   Keep remaining editors reachable during the move. Preserve wall density,
   task view, selected navigation and Back behavior.
2. Move the remaining editors by group. Load only the selected screen’s
   data and shared prerequisites. Keep `/admin` for sign-in and guided setup.
   Point existing shortcuts, including member setup from Tasks, at the
   relevant screen. Update the affected guides.
3. Treat every Settings route as Settings in the
   [wall idle controller](../apps/web/src/components/app-shell/wall-idle-return.ts).
   Retain draft, focus, pairing and photo cleanup behavior as screens unmount.

**Acceptance.** Open Photos directly, reload and navigate back on a phone.
Verify that a stalled calendar request cannot block Appearance, that a wall
stays in Settings while idle and that browsing the index never prompts for
administrator credentials.

## 2. Turn off Meals across the household

Start with Meals enabled for existing households. Enforce administrator
access on the server for changing the switch. Propagate changes to open
devices through the household change stream.

Hide Meals in navigation, links, the widget picker and both default and
custom Today layouts. Stop dinner reads when hidden. A saved recipe URL
should explain that Meals is off. Preserve existing grocery list items,
recipes, dinner plans and layout choices. Keep the switch reachable.

**Acceptance.** Turn Meals off from a phone with a wall already open.
Check both screens and a fresh browser. Turn it back on and verify the same
recipe, dinner date and widget placement. Check that a device override
cannot bring Meals back while it is off.

Consider Rewards, Allowances, Countdowns, Weather and Kitchen timers next.
Decide what happens to active timers and other alerts before adding switches.

## 3. Store shared pages and widget instances

Reserve page creation, editing, duplication and deletion for administrators.
Check these permissions on the server. Give each page a stable ID, a name,
a revision and a shareable URL such as `/pages/:id`. Keep links valid after
renaming. Give each widget instance its own ID, type, options and placement.
Two chore widgets can use different members and filters. Both read the same
underlying household records.

Start with School Morning. Reuse [Today’s widgets](displays.md#today-layout-api)
and extract their data and actions from the
[dashboard](../apps/web/src/today/components/today-dashboard.ts) as needed. Expand the
catalog with interactive calendars, selected lists, meal plans, clocks and
photos as their behavior is defined.

**Acceptance.** Open School Morning on two devices. Complete a chore on one
and see it update on both. Verify separate filters, shared reads and a
useful recovery action when a referenced member or list disappears.

## 4. Build the freeform page editor

Administrators can start blank, duplicate a page, add and configure widgets,
move and resize them on a snapping grid, preview, then save or discard the
whole draft. Keep editing gestures separate from normal widget actions.
Offer touch and keyboard controls for positioning and resizing.

- **Responsive layouts.** Generate phone, tablet and desktop layouts from
  one arrangement. Allow independent overrides and a way to return each size
  to automatic layout. Keep widget identity and configuration shared.
- **Canvas.** Choose vertical scrolling or fit-to-screen per page. Preview
  portrait and landscape. Flag overlaps and impossible fits before saving.
  Preserve readable text and touch targets when space is tight.
- **Interaction.** Let people check off chores, edit lists and browse a
  calendar in place. Adapt the content to the available space. Keep layout
  previews from accidentally changing household data.

**Acceptance.** Build School Morning, adjust only its phone layout and
confirm the wall stays unchanged. Exercise both canvas modes. Discard a
draft and recover from a concurrent save without losing either edit.

## 5. Customize navigation and home

Mix built-in destinations and shared pages in a household order. Allow a
device to hide or reorder entries and reset to household defaults. Put
overflow in a reachable menu. Keep Settings available even with no visible
destinations. Let a paired wall start on School Morning and return there
when idle. Preserve explicit links, wall holds and active edits.

**Acceptance.** A phone can start on Calendar while the wall starts on
School Morning. Test long labels, narrow screens, a deleted start page and
a disabled destination. Provide a safe fallback without a redirect loop.

## 6. Move Today without losing existing layouts

Create Today as an ordinary editable page. Preserve `/today`, member
filters and existing home links. Restore defaults explicitly. Keep this
separate from resetting one display’s navigation.

Today currently has [one layout per browser](displays.md#customize-today).
We propose creating a shared default and keeping each display’s custom
layout until an administrator chooses to adopt the shared page or save
the old layout as a separate page. Never pick one browser’s layout as
everyone’s default. Keep the old records through rollout.

**Acceptance.** Upgrade two differently customized displays and one untouched
display. Verify order, visibility, size and launch behavior before and after
a repeated migration. Test old clients and rollback before retiring the
legacy layout API.

## Implementation handoff

The starting point is `origin/main` at `40922059` plus these documents.
Use the remote branch, which includes the brief. In a fresh clone run

```sh
git fetch origin
git switch --track origin/docs/household-customization
git switch -c feat/settings-routes
pnpm install --frozen-lockfile
```

Use Node 26 and the pnpm release pinned in [package.json](../package.json).
Read [AGENTS.md](../AGENTS.md), [web architecture](web-architecture.md),
[the domain map](domain-map.md) and the relevant phase guide. Use the
installed Effect v4 guides and source for runtime APIs. Before UI changes
read [the component chooser](design-system/foundations.md#choosing-a-component)
and the relevant Orchard guides. Base components require Jeremy’s explicit
approval to change. The work needs no untracked files from another machine.

Start each later phase from the integrated result of its predecessors.
If the brief lands separately, base the implementation on current main.
Keep the [roadmap](ROADMAP.md), affected user guides and domain map current.
Record completed work, PRs, verification and remaining decisions here so
a fresh checkout always shows where to resume.

### Shared engineering rules

- Extend the [typed API](../packages/domain/src/api.ts) before introducing
  new household operations. Put contracts in the domain, validation at the
  boundary, transactions in area stores and cross-area rules in services.
  Register groups, layers, package exports and append-only
  [migrations](../apps/server/src/migrations/index.ts). Shared code uses
  Effect SQL across SQLite and Postgres. Never edit a shipped migration.
- For the proposed versioned settings, a missing row reads as defaults at
  version zero. Compare versions atomically, including concurrent first
  writes. A changed save advances once. An identical retry at the current
  or immediately preceding version returns the saved state without another
  notification. Other stale saves return `409 Conflict`. Keep the draft
  and offer reload or review against the latest version. A failed save
  must not look successful.
- Reuse the [change stream](../apps/server/src/changes/household-changes.ts).
  Notify only after commit, refetch on ready and changed, and retain last
  confirmed state through temporary failures. Scope reads to the current
  route, display and visible widget instances. Avoid one stream per widget.
- Follow [administration](admin.md) for protected writes. Test direct HTTP
  access, including the deliberate-write header, without relying on UI
  visibility. Give every endpoint an [MCP tool or a permitted exclusion](mcp.md)
  in the same change. Never forward admin credentials. Register tools and
  exclusions in [the registry](../apps/mcp/src/tools/index.ts), cover errors,
  update the tool table and affected skills, regenerate embedded skills and
  run the coverage and integration tests.

### Verification for each delivery

Start with the failure each change could introduce. Extend the nearest
test. Use pure tests for rules, Effect UI scenes and plays for drafts and
read races, and focused Playwright journeys for navigation, real input,
layout and multi-device updates. Run changed store and direct HTTP tests on
SQLite and a disposable Postgres database using `TEST_DATABASE_URL`.
Include both workerd stores when changing runtime persistence.

```sh
pnpm check
pnpm build
pnpm exec playwright install chromium webkit
E2E_MATRIX=quick E2E_SUITE=app pnpm test:e2e e2e/web/settings-loading.spec.ts
```

The last command shows the first phase’s focused run. Select the affected
specs in each guide and check [CI selectors](ci.md#local-runs). Read the
matching verification skills and run `pnpm verify:model <component>` for
affected coverage only. Reconcile changed fingerprints with the model and
traces. Ordinary tests do not run these checks.

Follow [Preview verification](preview-verification.md) and the repository’s
visual review. Check the app and available stories, 320px phones, both sides
of layout breakpoints, tablets and walls, portrait and landscape, light and
dark, touch and keyboard. Review screenshots and flow recordings locally.
Attach evidence to the PR, including redacted HTTP and MCP transcripts when
relevant. Run `pnpm verify` before merging. Verify the matching ready PR
Preview briefly and close its browsers. Docs-only changes receive no Preview.

## Working assumptions

The decisions above reflect the agreed product direction. The guides give
**proposed defaults** for details that have not been approved separately.
Treat new endpoint names, payloads, database structures and numeric limits
as design proposals. They describe future behavior, not available APIs.

| Topic                | Proposed starting point                                                                                   | Guide                               |
| -------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Administrator access | Require protected administration for shared changes on private installs. Keep the explicit demo editable. | [2](customization/02-features.md)   |
| Meals                | Hide the feature in the app, preserve direct API and MCP access and let an open draft finish.             | [2](customization/02-features.md)   |
| Page creation        | Ship a working School Morning preset before the full editor.                                              | [3](customization/03-pages.md)      |
| Grid                 | Use 4, 8 and 12 columns. Reject collisions and fall back to scrolling when necessary.                     | [4](customization/04-editor.md)     |
| Navigation           | Administrators edit shared defaults. Devices control their own overrides. Fall back to Today.             | [5](customization/05-navigation.md) |
| Migration            | Preserve each customized display until an administrator chooses a transition.                             | [6](customization/06-today.md)      |
