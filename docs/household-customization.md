# Household customization

**Product brief and delivery plan · 29 December 2026**

Start with Settings routes. Each phase should ship independently.

A household administrator builds **School Morning** on a phone. The kitchen
wall opens it at startup with the weather, departure checklist, two
children’s chores and the day’s agenda. Someone checks off a chore on the
wall. The same page on the phone updates, even though the phone opens
Calendar by default.

The household stops planning dinners in Fridgedoor. An administrator turns
off Meals once. It disappears from every device. Months later, turning it
back on restores recipes, plans and dinner widgets where people left them.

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
   [wall idle controller](../apps/web/src/shell/wall-idle-return.ts).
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
[dashboard](../apps/web/src/today/today-dashboard.ts) as needed. Expand the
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
the old layout as a separate page. Never pick one
browser’s layout as everyone’s default. Keep the old records through rollout.

**Acceptance.** Upgrade two differently customized displays and one untouched
display. Verify order, visibility, size and launch behavior before and after
a repeated migration. Test old clients and rollback before retiring the
legacy layout API.

## Implementation and verification

Define new operations in the typed household API first. Validate permissions,
versions, retries and conflicts on the server. Exercise SQLite and Postgres,
document HTTP behavior and add matching [MCP tools or documented exclusions](mcp.md).
Keep administrator credentials out of MCP. Update the [domain map](domain-map.md)
as each area lands.

Test layout and navigation rules with pure cases, editor drafts and failed
reads headlessly, and touch, focus, reflow and cross-device updates in the
browser. Check 320px phones, tablet and wall sizes in both orientations.
Follow the [repository checks](../AGENTS.md) and run affected local models
for each implementation change.

## Decisions still needed

- **Before phase 2**, specify how administrator-only changes work when
  [administration](admin.md) is disabled. Decide whether turning off Meals
  also blocks direct API and MCP operations, and how to protect an open draft.
- **Before phase 4**, choose grid dimensions, collision handling and the
  fallback when a page cannot fit at the minimum usable widget sizes.
- **Before phase 5**, decide who can edit household navigation and device
  overrides, and where to return if a page is deleted.
- **Before phase 6**, agree on the migration policy for conflicting display
  layouts and the behavior of old clients during rollout.
