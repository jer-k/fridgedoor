# Domain map

This map shows where each household area lives, from its API contract to its
tables and screens. It also shows which areas depend on each other and lists
known structural problems. It was built from `main` at `f32739e` and updated
as issues were fixed. Update it when you add, move or split an area.

Use it before changing an area to answer three questions:

- Which files make up the area?
- Which other areas does it touch?
- Which known problems affect it?

## Tiers

| Tier      | Packages                                                                   | Depends on                     |
| --------- | -------------------------------------------------------------------------- | ------------------------------ |
| Libraries | `packages/calendar`, `packages/components`, `packages/storybook-effect-ui` | No other workspace package     |
| Contract  | `packages/domain`                                                          | `@fridgedoor/calendar` only    |
| Apps      | `apps/server`, `apps/web`, `apps/mcp`                                      | The contract and the libraries |

The libraries know nothing about fridgedoor. Every area follows the same
path through the other two tiers:

1. One module in `packages/domain` defines its schemas, errors and
   `HttpApiGroup`. `api.ts` only adds the groups to `FridgedoorApi`.
2. A handler in `apps/server/src` serves the group. It calls a Store service
   that runs the SQL.
3. In `apps/web/src`, a Query reads the group. A component runs a Command
   to write to it.
4. [MCP tools](mcp.md) in `apps/mcp/src/tools/` derive their schemas from
   the same groups and call them over HTTP through the typed API client.
5. After every write, the [household change stream](#change-stream) tells
   open screens to refetch.

## Areas

Domain paths are relative to `packages/domain/src`, server paths to
`apps/server/src` and web paths to `apps/web/src`. Each server area has a
folder. In it, `api.ts` holds the handlers, `store.ts` the SQL and
`service.ts` rules that span Stores. Tests mirror these paths under
`apps/server/test`. The number after each API
group is its endpoint count. There are 168 endpoints in 30 groups. The
`changes` group is described under [Shared pieces](#change-stream).

| Area                          | Domain and API groups                                                                                                                    | Server                                                                                                                                                                                                                             | Tables                                                                                                                                                                                                                                                             | Web                                                                                                                                                                                                                                                          | Guides                                                                            |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Administration                | `admin.ts`. `admin` (3)                                                                                                                  | `admin/` with `access.ts`, `api.ts` and `store.ts` (`AdminStore`). Also guards member and time zone changes                                                                                                                        | `fridgedoor_household`                                                                                                                                                                                                                                             | `pages/admin.ts`, `household/components/setup-summary.ts`, `household/components/setup-progress.ts`, `pages/settings.ts`, `admin/queries/get-admin-access.ts`                                                                                                | [Administration](admin.md)                                                        |
| Household time zone           | `household-time-zone.ts`. `householdTimeZone` (2)                                                                                        | `household-time-zone/`: `api.ts`, `store.ts` (`HouseholdTimeZoneStore`)                                                                                                                                                            | `fridgedoor_household_time_zone`                                                                                                                                                                                                                                   | `household/components/household-time-zone-settings.ts`, `household/queries/get-household-time-zone.ts`                                                                                                                                                       | [Household time zone](household-time-zone.md)                                     |
| Members                       | `members.ts`. `members` (5)                                                                                                              | `members/`: `api.ts`, `store.ts` (`MemberStore`)                                                                                                                                                                                   | `fridgedoor_members`                                                                                                                                                                                                                                               | `household/components/household-settings.ts`, `members/components/member-picker.ts`, `members/queries/list-members.ts`                                                                                                                                       |                                                                                   |
| Calendars and events          | `calendar.ts`. `calendars` (12) and `events` (11)                                                                                        | `calendars/`: `api.ts`, `service.ts` (`CalendarService`), `store.ts` (`HouseholdCalendarStore`), `errors.ts`. `database.ts`, `CalendarStore` from `@fridgedoor/calendar/sql`                                                       | `fridgedoor_calendar_owners`. The calendar library owns `calendar_calendars`, `calendar_events` and `calendar_overrides`                                                                                                                                           | `calendars/components/` (`day-agenda.ts`, `people-view.ts`, `schedule-review.ts`), `pages/calendar.ts`, `calendars/queries/`                                                                                                                                 | [Calendar API](calendar-api.md), [removal](calendar-removal.md)                   |
| Calendar feeds                | `ics-feed-aliases.ts`, `google.ts`, `caldav.ts`. `icsFeedAliases` (2), `google` (7) and `caldav` (4)                                     | `feeds/`: `api.ts`, `ics-subscriptions.ts`, `ics-feed-aliases.ts`, `google-calendars.ts`, `google-appointment.ts`, `caldav-calendars.ts`, `sync-scheduler.ts`, `feed-policy.ts`. Runtime adapters in `node/` and `cloudflare/`     | `fridgedoor_ics_subscriptions`, `fridgedoor_google_accounts`, `fridgedoor_google_calendars`, `fridgedoor_caldav_accounts`, `fridgedoor_caldav_calendars`. Migration 37 stores per-link grants. The library owns `calendar_remote_events` and `calendar_sync_state` | `calendars/components/ics-feed-setup.ts`, `calendars/components/calendar-settings.ts`, `calendars/queries/list-ics-feed-aliases.ts`. `calendars/components/google-write-settings.ts` and `calendars/components/event-editor.ts`. No provider sign-in screens | [ICS](ics-subscriptions.md), [Google](google-setup.md), [CalDAV](caldav-setup.md) |
| Event settings and departures | `calendar.ts`. `events.setTravel`, `events.getTravel`, `events.setReminderException`, `events.getReminderException`, `events.departures` | `travel/service.ts` (`TravelService`), `travel/cleanup.ts`. Handlers in `calendars/api.ts`                                                                                                                                         | `fridgedoor_event_travel`, `fridgedoor_event_reminder_exceptions`                                                                                                                                                                                                  | `calendars/components/event-travel-editor.ts`, `calendars/components/event-reminder-exception-editor.ts`, `today/components/today-departure.ts`                                                                                                              | [Travel](calendar-travel.md)                                                      |
| Departure preparation         | `departure-preparation.ts`. `departurePreparation` (5)                                                                                   | `departure-preparation/`: `api.ts`, `store.ts` (`DeparturePreparationStore`), `links.ts`                                                                                                                                           | `fridgedoor_departure_preparation`, `fridgedoor_departure_preparation_links`                                                                                                                                                                                       | `calendars/components/event-preparation-editor.ts`, `calendars/components/preparation-items.ts`, `calendars/queries/`, `today/`                                                                                                                              | [Departure preparation](departure-preparation.md)                                 |
| Tasks                         | `tasks.ts`. `tasks` (11) and `taskViews` (4)                                                                                             | `tasks/`: `api.ts`, `store.ts` (`TaskStore`), `occurrences.ts`, `slot-revisions.ts`, `streaks.ts`, `versioned.ts`                                                                                                                  | `fridgedoor_tasks`, `fridgedoor_task_assignees`, `fridgedoor_task_completions`, `fridgedoor_task_once_slot_revisions`, `fridgedoor_task_slot_revisions`, `fridgedoor_task_views`                                                                                   | Board, My routine and Streaks in `tasks/`, `pages/tasks.ts`, `tasks/queries/`. Scheduled slots in `calendars/components/calendar-chores.ts`.                                                                                                                 | [Routines](task-routines.md), [completions](task-completions.md)                  |
| Task recognition              | `task-recognition.ts`. `taskRecognition` (2)                                                                                             | `tasks/api.ts`, `TaskStore`                                                                                                                                                                                                        | `fridgedoor_task_recognition`                                                                                                                                                                                                                                      | `tasks/components/recognition-settings.ts`, `tasks/queries/get-recognition-review.ts`                                                                                                                                                                        | [Recognition](task-recognition.md), [star review](household-star-review.md)       |
| Rewards                       | `rewards.ts`. `rewards` (8)                                                                                                              | `rewards/`: `api.ts`, `store.ts` (`RewardsStore`), `migration.ts`, `write.ts`                                                                                                                                                      | `fridgedoor_rewards`, `fridgedoor_reward_accounts`, `fridgedoor_reward_receipts`, `fridgedoor_reward_write_lock`                                                                                                                                                   | `rewards/components/rewards-settings.ts`, `components/confirmation-press.ts`, `rewards/queries/`                                                                                                                                                             | [Member rewards](rewards.md), [Settings](rewards-ui.md)                           |
| Allowances                    | `allowances.ts`. `allowances` (10)                                                                                                       | `allowances/`: `api.ts`, `store.ts` (`AllowancesStore`), `read.ts`, `accounts.ts`, `completion.ts`, `removal.ts`, `migration.ts`                                                                                                   | `fridgedoor_allowance_accounts`, `fridgedoor_allowance_rates`, `fridgedoor_allowance_chores`, `fridgedoor_allowance_offers`, `fridgedoor_allowance_entries`, `fridgedoor_allowance_receipts`                                                                       | `allowances/components/allowance-settings.ts`, `allowances/queries/`                                                                                                                                                                                         | [Allowances](allowances.md)                                                       |
| Lists                         | `lists.ts`. `lists` (15) and `listTemplates` (5)                                                                                         | `lists/`: `api.ts`, `store.ts` (`ListStore`)                                                                                                                                                                                       | `fridgedoor_lists`, `fridgedoor_list_items`, `fridgedoor_list_batches`, `fridgedoor_list_aisles`, `fridgedoor_list_item_assignments`, `fridgedoor_list_templates`, `fridgedoor_list_template_items`                                                                | `lists/`, `pages/lists.ts`, `lists/queries/`                                                                                                                                                                                                                 | [Lists](lists.md)                                                                 |
| Meals and dinners             | `dinners.ts`. `dinners` (5) and `meals` (4)                                                                                              | `dinners/`: `api.ts`, `store.ts` (`DinnerStore`), `groceries-service.ts` (`WeekGroceriesService`), `groceries-store.ts` (`WeekGroceriesStore`)                                                                                     | `fridgedoor_meals`, `fridgedoor_dinners`, `fridgedoor_week_groceries_receipts`                                                                                                                                                                                     | `meals/`, `pages/meals.ts`, `domain/meals/recipe-draft.ts`, `meals/queries/`, `lists/queries/list-ingredient-destinations.ts`                                                                                                                                | [Dinners](dinners.md), [groceries](meal-groceries.md)                             |
| Countdowns                    | `countdowns.ts`. `countdowns` (5)                                                                                                        | `countdowns/`: `api.ts`, `store.ts` (`CountdownStore`)                                                                                                                                                                             | `fridgedoor_countdowns`                                                                                                                                                                                                                                            | `countdowns/`, `countdowns/queries/list-countdowns.ts`                                                                                                                                                                                                       | [Countdowns](countdowns.md)                                                       |
| Announcements                 | `announcements.ts`. `announcements` (5)                                                                                                  | `announcements/`: `api.ts`, `store.ts` (`AnnouncementStore`), `migration.ts`                                                                                                                                                       | `fridgedoor_announcements`                                                                                                                                                                                                                                         | `announcements/`, `announcements/queries/list-announcements.ts`, `pages/today.ts`                                                                                                                                                                            | [Announcements API](announcements.md)                                             |
| Kitchen timers                | `kitchen-timers.ts`. `kitchenTimers` (7)                                                                                                 | `kitchen-timers/`: `api.ts`, `store.ts` (`KitchenTimerStore`)                                                                                                                                                                      | `fridgedoor_kitchen_timers`                                                                                                                                                                                                                                        | `kitchen-timers/`, `kitchen-timers/queries/list-kitchen-timers.ts`, `components/app-shell/app-shell.ts`                                                                                                                                                      | [Kitchen timers](kitchen-timers.md)                                               |
| Reminders                     | `reminders.ts`. `reminders` (4)                                                                                                          | `reminders/`: `api.ts`, `service.ts` (`ReminderService`), `store.ts` (`ReminderStore`)                                                                                                                                             | `fridgedoor_reminder_settings`, `fridgedoor_reminder_actions`, `fridgedoor_reminder_receipts`                                                                                                                                                                      | `reminders/`, `pages/settings.ts`, `components/app-shell/app-shell.ts`                                                                                                                                                                                       | [Reminders](reminders.md)                                                         |
| Displays                      | `displays.ts`. `displays` (11)                                                                                                           | `displays/`: `api.ts`, `store.ts` (`DisplayStore`), `night-schedules.ts` (`NightScheduleStore`), `today-layouts.ts` (`TodayLayoutStore`), `appearance.ts` (`DisplayAppearanceStore`), `screensaver.ts` (`DisplayScreensaverStore`) | `fridgedoor_displays`, `fridgedoor_display_night_schedules`, `fridgedoor_display_today_layouts`, `fridgedoor_display_appearances`, `fridgedoor_display_screensavers`                                                                                               | `displays/`, `domain/displays/night-schedule.ts`, `pages/home.ts`, `displays/queries/get-display.ts`, `displays/queries/get-night-schedule.ts`, `components/app-shell/wall-idle-return.ts`                                                                   | [Displays](displays.md)                                                           |
| Household photos              | `photos.ts`. `photoLibrary` (4), `wallPhotos` (5)                                                                                        | `photos/api.ts`, `photos/store.ts` (`PhotoLibraryStore`), `photos/access.ts`, `node/photo-library.ts`                                                                                                                              | `fridgedoor_photo_library`, `fridgedoor_photos`, `fridgedoor_photo_albums`, `fridgedoor_album_photos`, `fridgedoor_album_grants` (migration 38)                                                                                                                    | Private Node, /admin and Settings, `photos/` and `displays/components/demo-screensaver.ts`                                                                                                                                                                   | [Photos](household-photos.md)                                                     |
| Display pairing               | `display-pairing.ts`. `displayPairing` (3), `namedDisplays` (4)                                                                          | `displays/pairing-api.ts`, `pairing-store.ts` (`DisplayPairingStore`), `admin/access.ts`                                                                                                                                           | `fridgedoor_display_links`, `fridgedoor_pairing_attempts` (migration 34)                                                                                                                                                                                           | `displays/components/pairing-settings.ts`, `displays/components/named-displays.ts`                                                                                                                                                                           | [Pairing](display-pairing.md)                                                     |
| Weather                       | `weather.ts`. `weather` (3)                                                                                                              | `weather/`: `api.ts`, `service.ts` (`WeatherService`), `provider.ts`. `node/weather-provider.ts`                                                                                                                                   | `fridgedoor_weather_settings`                                                                                                                                                                                                                                      | `weather/`, `weather/queries/`                                                                                                                                                                                                                               | [Weather](weather.md)                                                             |
| System                        | `health.ts`. `system` (1)                                                                                                                | `system/api.ts`                                                                                                                                                                                                                    |                                                                                                                                                                                                                                                                    | `api/queries/get-health.ts`                                                                                                                                                                                                                                  | [Architecture](architecture.md)                                                   |

Display appearance is loaded through `displays/queries/get-display-appearance.ts`.
`displays/components/display-appearance-scope.ts` scopes it to the browser’s display ID,
and `components/app-shell/document-appearance.ts` applies it across app screens and dialogs.
`displays/screensaver.ts` owns demo photo screensaver settings through
`DisplayScreensaverStore`. Migration 26 lives in `displays/screensaver-migration.ts`.
The capability read combines the screensaver revision and enabled state with
the operator permission in `displays/private-photos.ts`. Only
`node/private-photos.ts` supplies the opt-in.
The slideshow settings panel uses `displays/components/screensaver-settings.ts` and
`displays/queries/get-display-screensaver.ts`. The wall idle controller in
`components/app-shell/wall-idle-return.ts` selects when to show `displays/components/demo-screensaver.ts`.
`displays/components/private-photo-settings.ts` and `displays/components/private-photo-playback.ts`
own local import, review and playback. `displays/services/private-photo-images.ts`
prepares bounded, metadata-free JPEGs from a folder snapshot or selected files.
`displays/services/private-photo-access.ts` checks operator permission and
`displays/services/private-photo-store.ts` keeps revision-specific approval and
individual slides in local IndexedDB, with support for older inline collections.

The Today page is not an area. `today/components/today-dashboard.ts` composes calendars,
countdowns, meals, tasks, weather, travel and departure preparation.
`pages/today.ts` adds kitchen timers, announcements and the opt-in rewards
progress widget. It reads the display layout from `displays/queries/get-today-layout.ts`.
`displays/components/today-layout-editor.ts` edits the display’s widget order, visibility
and size. My routine and the Today widget both use the read-only progress
component in `rewards/` and the member account query in `rewards/queries/get-member-rewards.ts`.

## Shared pieces

### Shared contract types

`shared.ts` in the domain holds what every area uses: `Id`, `Version`,
`NotFound`, `Conflict` and `DatabaseUnavailable`. It imports nothing from
the areas, so using it adds no dependency between them.

### Change stream

`HouseholdChanges` in `changes/household-changes.ts` owns the household's in-process
bus. After a write commits, `notify` publishes `changed`. Every app Store
calls it. `CalendarStore` keeps its own stream for calendar writes, and
`HouseholdChanges.changes` merges the two. `changes.ts` in the domain defines
the `changes` group, and its `stream` endpoint (`GET /api/changes`) sends the
merged stream as server-sent events. In the web app, `household-changes/services/household-changes.ts` keeps the
connection open, reconnects with backoff and tells pages to refetch.
The web client aborts an attempt after 45 seconds without response headers
or 45 seconds without body bytes. The server sends a keepalive comment every
15 seconds, so an idle stream can stay open. After a timeout the client
reports the disconnection and reconnects with its usual backoff. Pages
refetch on the new stream's `ready` or `changed` signal. Watched household
queries retry transient read failures after five seconds and retain their
last good value. A successful read stops retries. A permanent response,
such as a missing ID, waits for another invalidation or a manual refresh.
Weather conditions and the reminder inbox use their own polling intervals.

### Runtime ports

`apiLayer(platform)` in `apps/server/src/api.ts` builds the API from what a
runtime provides: `SqlClient`, `CalendarStore`, `HouseholdChanges`,
`CalendarNamespace`, `HttpClient`, `IcsFeedPolicy` and `SyncScheduler`.
`migratedDatabase` in `database.ts` builds the database ports together, so
every Store and the demo seeding share one change bus. `node/app.ts` and
`cloudflare/worker.ts` provide them. The handlers and Stores are the same on
both runtimes.

### Table names

App table names are exported from `migrations/index.ts`,
`migrations/lists.ts`, `migrations/list-aisles.ts` and
`migrations/kitchen-timers.ts`. Announcements owns its table and migration in
`announcements/migration.ts`. Displays owns its screensaver table and migration in
`displays/screensaver-migration.ts`. Private album tables live in
`photos/migration.ts`. Weekly grocery receipts live in
`dinners/groceries-migration.ts`. Stores import the migration modules to get
table names.

### Demo data

`demo-data.ts` seeds a sample household through `MemberStore`,
`HouseholdCalendarStore` and `TaskStore`
and records initialization in `fridgedoor_demo_initialization`.
The long-lived main demo and fresh PR demos include a [read-only snapshot](cloudflare.md#google-test-calendar-in-public-demos)
from `preview-calendar.ts`. It has no Google connection or poll schedule.

### Web data layer

Follow [Web architecture](web-architecture.md) for placement and ownership.
Each slice sits under `apps/web/src/`. For example, the Settings page
uses `allowances/components/allowance-settings.ts`. Its reads live in
`allowances/queries/` and its amount helpers in `domain/allowances/`.
The corresponding tests and stories live in `apps/web/test/allowances/components/`.

- A slice keeps its components and their Commands in `components/`, its
  queries in `queries/` and its clients and other services in `services/`.
  For example, `displays/services/display-preferences.ts` provides `DisplayClient`.
- `domain/<slice>/` holds pure schemas and functions. The calendar date
  helpers live in `domain/calendars/day-range.ts`.
- Shared components and package wrappers live in `components/`. The
  [Orchard library](component-library.md) lives in `components/ui/`.
- `components/app-shell/` composes navigation and display behavior across
  pages. Each route has a page in `pages/`. The root `app.ts` binds them.

`api/services/api.ts` defines the per-area clients. A query or Command asks
only for the clients of the areas it reaches. `HouseholdConnection` builds
the changes endpoint with a transport scoped to each connection attempt.

| Client                    | API groups                           |
| ------------------------- | ------------------------------------ |
| `SystemApi`               | `system`                             |
| `changesEndpoint`         | `changes.stream`                     |
| `AdminApi`                | `admin`                              |
| `MembersApi`              | `members`                            |
| `CalendarApi`             | `calendars`, `events`                |
| `CalendarFeedsApi`        | `icsFeedAliases`, `google`, `caldav` |
| `DeparturePreparationApi` | `departurePreparation`               |
| `TasksApi`                | `tasks`, `taskViews`                 |
| `AllowancesApi`           | `allowances`                         |
| `TaskRecognitionApi`      | `taskRecognition`                    |
| `ListsApi`                | `lists`, `listTemplates`             |
| `MealsApi`                | `dinners`, `meals`                   |
| `AnnouncementsApi`        | `announcements`                      |
| `CountdownsApi`           | `countdowns`                         |
| `KitchenTimersApi`        | `kitchenTimers`                      |
| `RemindersApi`            | `reminders`                          |
| `DisplaysApi`             | `displays`                           |
| `WeatherApi`              | `weather`                            |

`displays/services/display-preferences.ts` provides `DisplayClient`. Each component
provides the clients its queries and Commands need. `TodayDashboard`
provides seven area client layers. Commands refresh queries by naming them, often
one entry, as in `invalidates: (params) => [GetSharedList.entry(params)]`.
That is more precise than a `Query.Tag`, which refetches every query that
carries it, so the app uses no tags. The household change stream refetches
open queries after writes from other devices.

## Cross-area dependencies

Shared contract types and the change stream are not areas, so the graph
leaves them out.

```mermaid
flowchart LR
  feeds[Calendar feeds] --> members[Members]
  feeds --> calendars[Calendars and events]
  calendars --> travel[Travel]
  prep[Departure preparation] --> tasks[Tasks]
  prep --> members
  prep --> travel
  prep --> calendars
  calendars --> prep
  tasks --> calendars
  recognition[Task recognition] --> tasks
  rewards[Rewards] --> recognition
  rewards --> members
  allowances[Allowances] --> tasks
  allowances --> members
  meals[Meals] --> lists[Lists]
  reminders[Reminders] --> calendars
  reminders --> travel
  reminders --> tasks
```

| From                         | To                                                      | Layer               | Reason                                                                                                                                                                                                                                 |
| ---------------------------- | ------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Departure preparation        | Tasks                                                   | All three           | Uses `PartOfDay`. `DeparturePreparationStore` calls `TaskStore` and also reads task and member tables directly. Preparation checklists complete chores. `PreparationLinksFollowReorders` implements the tasks area's `TaskReorderHook` |
| Departure preparation        | Members, travel                                         | Server              | Uses `HouseholdCalendarStore`. `departure-preparation/links.ts` reads `fridgedoor_members` and `fridgedoor_event_travel`                                                                                                               |
| Task recognition             | Tasks                                                   | Domain, server      | Uses `TaskCompletionTarget`. `TaskStore` serves the group                                                                                                                                                                              |
| Rewards                      | Members, task recognition, tasks                        | Server              | `RewardsStore` reads current members and live recognition. Member, task, preparation completion and reward writes share the database reward lock. Star changes rotate the affected balance review versions.                            |
| Tasks, departure preparation | Calendars                                               | Domain              | Both query occurrences with `OccurrenceQuery`. Departure preparation also uses `CalendarErrors` and `TravelMinutes`                                                                                                                    |
| Meals                        | Lists                                                   | Domain, server, web | Uses `ListItemText`. The weekly review dialog uses the dinners API and shared list queries. Weekly writes go through `ListStore`                                                                                                       |
| Calendar feeds               | Members, calendars                                      | Server              | Feed services use `HouseholdCalendarStore`, `CalendarStore` and `SyncScheduler`. ICS subscriptions check owners with `MemberStore`                                                                                                     |
| Calendar feeds               | Calendars                                               | Domain              | Their groups reuse `CalendarErrors`. The `calendars` group returns `GoogleNotConfigured` and feed errors from `calendar.ts`                                                                                                            |
| Calendars                    | Travel                                                  | Server              | `database.ts` passes `deleteEventSettings` from `travel/cleanup.ts` to `CalendarStore`, which runs it when events are deleted                                                                                                          |
| Members                      | Tasks                                                   | Web                 | Member edits refresh `ListTasks` and `ListTaskOccurrences`                                                                                                                                                                             |
| Tasks, task recognition      | Members                                                 | Web                 | `TaskBoard`, `TaskRoutine` and `RecognitionSettings` read members through `MembersApi`. `RecognitionSettings` also reads tasks through `TasksApi`                                                                                      |
| Calendars, calendar feeds    | Members                                                 | Web                 | `CalendarSettings`, `IcsFeedSetup` and the calendar page read owners through `MembersApi`                                                                                                                                              |
| Calendars                    | Departure preparation                                   | Server              | `CalendarService.replaceEvent` checks the reviewed checklist revision through `DeparturePreparationStore` inside the event write transaction.                                                                                          |
| Calendars                    | Departure preparation                                   | Web                 | `MonthView`, `EventTravelEditor` and the calendar page edit an event's checklist through `DeparturePreparationApi`                                                                                                                     |
| Reminders                    | Tasks, calendars, travel, displays, household time zone | Domain, server      | Uses display IDs, expanded event and travel departures, unfinished chore occurrences and the household schedule zone                                                                                                                   |
| App shell                    | Kitchen timers, tasks, displays                         | Web                 | `components/app-shell/app-shell.ts` and `components/app-shell/wall-idle-return.ts` compose `kitchen-timers/`, `tasks/` and `displays/` for every page                                                                                  |
| Tasks, departure preparation | Household time zone                                     | Server              | Task completions, new preparation links and checklist check-offs check the configured zone inside their write transaction                                                                                                              |
| Allowances                   | Members, tasks, household time zone                     | Server              | Personal completion writes capture bonus offers. Allowance writes use the transaction lock shared by task, member and preparation writes. Weekly schedules save their time zone at setup.                                              |

## Structural issues

None are open. Fixed issues and the decisions behind them are recorded in
the sections above. Add new issues here in the suggested order for cleanup.

## How this map was built

Scripts read the source at `f32739e` and collected four things:

- import graphs for each package and app
- SQL `INSERT`, `UPDATE` and `DELETE` statements, matched to the exported
  table name constants
- web calls such as `api.tasks.complete`, matched to the endpoint names in the
  domain contracts
- each Command's `invalidates` list

Calls made through a variable, such as the shopping aisle and kitchen timer
actions, were checked by hand. A file listed under an area may also serve
another area.
