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
| Apps      | `apps/server`, `apps/web`                                                  | The contract and the libraries |

The libraries know nothing about fridgedoor. Every area follows the same
path through the other two tiers:

1. `packages/domain` defines its schemas, errors and `HttpApiGroup`.
2. A handler in `apps/server/src` serves the group. It calls a Store service
   that runs the SQL.
3. In `apps/web/src`, a query in `queries/` reads the group, and a Command in
   a feature folder writes to it.
4. After every write, the [household change stream](#change-stream) tells
   open screens to refetch.

## Areas

Domain paths are relative to `packages/domain/src`, server paths to
`apps/server/src` and web paths to `apps/web/src`. The number after each API
group is its endpoint count. There are 106 endpoints in 20 groups. The
`changes` group is described under [Shared pieces](#change-stream).

| Area                  | Domain and API groups                                                                                    | Server                                                                                                                                                     | Tables                                                                                                                                                                                                                        | Web                                                                                                                                  | Guides                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Members               | `calendar.ts`. `members` (5) in `api.ts`                                                                 | `household.ts` (`Household`)                                                                                                                               | `fridgedoor_members`                                                                                                                                                                                                          | `household/household-settings.ts`, `components/member-picker.ts`, `queries/list-members.ts`                                          |                                                                                   |
| Calendars and events  | `calendar.ts`. `calendars` (8) and `events` (11) in `api.ts`                                             | `calendar-api.ts`, `household.ts`, `database.ts`, `CalendarStore` from `@fridgedoor/calendar/sql`                                                          | `fridgedoor_calendar_owners`. The calendar library owns `calendar_calendars`, `calendar_events` and `calendar_overrides`                                                                                                      | `calendar/`, `pages/calendar.ts`, `queries/calendar.ts`                                                                              | [Calendar API](calendar-api.md), [removal](calendar-removal.md)                   |
| Calendar feeds        | `calendar.ts`, `google.ts`, `caldav.ts`. `icsFeedAliases` (2), `google` (7) and `caldav` (4) in `api.ts` | `ics-subscriptions.ts`, `ics-feed-aliases.ts`, `google-calendars.ts`, `caldav-calendars.ts`, `sync-scheduler.ts`, `feed-policy.ts`, `node/`, `cloudflare/` | `fridgedoor_ics_subscriptions`, `fridgedoor_google_accounts`, `fridgedoor_google_calendars`, `fridgedoor_caldav_accounts`, `fridgedoor_caldav_calendars`. The library owns `calendar_remote_events` and `calendar_sync_state` | `calendar/ics-feed-setup.ts`, `calendar/calendar-settings.ts`, `queries/list-ics-feed-aliases.ts`. Google and CalDAV have no screens | [ICS](ics-subscriptions.md), [Google](google-setup.md), [CalDAV](caldav-setup.md) |
| Travel and departures | `calendar.ts`. `events.setTravel`, `events.getTravel` and `events.departures`                            | `calendar-travel.ts` (`CalendarTravel`)                                                                                                                    | `fridgedoor_event_travel`                                                                                                                                                                                                     | `calendar/event-travel-editor.ts`, `queries/travel.ts`, `today/today-departure.ts`                                                   | [Travel](calendar-travel.md)                                                      |
| Departure preparation | `departure-preparation.ts`. `departurePreparation` (5)                                                   | `departure-preparation-api.ts`, `departure-preparation.ts` (`DeparturePreparationStore`), `preparation-links.ts`                                           | `fridgedoor_departure_preparation`, `fridgedoor_departure_preparation_links`                                                                                                                                                  | `calendar/event-preparation-editor.ts`, `components/preparation-items.ts`, `queries/departure-preparation.ts`, `today/`              | [Departure preparation](departure-preparation.md)                                 |
| Tasks                 | `tasks.ts`. `tasks` (10) and `taskViews` (4) in `api.ts`                                                 | `task-api.ts`, `tasks/store.ts` (`TaskStore`), `tasks/occurrences.ts`, `tasks/slot-revisions.ts`, `tasks/versioned.ts`                                     | `fridgedoor_tasks`, `fridgedoor_task_assignees`, `fridgedoor_task_completions`, `fridgedoor_task_once_slot_revisions`, `fridgedoor_task_slot_revisions`, `fridgedoor_task_views`                                              | `tasks/`, `pages/tasks.ts`, `queries/task-board.ts`                                                                                  | [Routines](task-routines.md), [completions](task-completions.md)                  |
| Task recognition      | `task-recognition.ts`. `taskRecognition` (2)                                                             | `task-api.ts`, `TaskStore`                                                                                                                                 | `fridgedoor_task_recognition`                                                                                                                                                                                                 | `household/recognition-settings.ts`, `queries/recognition-review.ts`                                                                 | [Recognition](task-recognition.md), [star review](household-star-review.md)       |
| Lists                 | `lists.ts`. `lists` (15) and `listTemplates` (5)                                                         | `list-api.ts`, `lists/store.ts` (`ListStore`)                                                                                                              | `fridgedoor_lists`, `fridgedoor_list_items`, `fridgedoor_list_batches`, `fridgedoor_list_aisles`, `fridgedoor_list_item_assignments`, `fridgedoor_list_templates`, `fridgedoor_list_template_items`                           | `lists/`, `pages/lists.ts`, `queries/lists.ts`, `queries/list-templates.ts`                                                          | [Lists](lists.md)                                                                 |
| Meals and dinners     | `dinners.ts`. `dinners` (3) and `meals` (4)                                                              | `dinner-api.ts`, `dinner-store.ts` (`DinnerStore`)                                                                                                         | `fridgedoor_meals`, `fridgedoor_dinners`                                                                                                                                                                                      | `meals/`, `pages/meals.ts`, `queries/dinners.ts`, `queries/ingredient-review.ts`                                                     | [Dinners](dinners.md), [groceries](meal-groceries.md)                             |
| Countdowns            | `countdowns.ts`. `countdowns` (5)                                                                        | `countdown-api.ts`, `countdown-store.ts` (`CountdownStore`)                                                                                                | `fridgedoor_countdowns`                                                                                                                                                                                                       | `countdowns/`, `queries/countdowns.ts`                                                                                               | [Countdowns](countdowns.md)                                                       |
| Kitchen timers        | `kitchen-timers.ts`. `kitchenTimers` (7)                                                                 | `kitchen-timer-api.ts`, `kitchen-timer-store.ts` (`KitchenTimerStore`)                                                                                     | `fridgedoor_kitchen_timers`                                                                                                                                                                                                   | `kitchen-timers/`, `queries/kitchen-timers.ts`, `components/app-shell.ts`                                                            | [Kitchen timers](kitchen-timers.md)                                               |
| Displays              | `displays.ts`. `displays` (4)                                                                            | `display-api.ts`, `displays.ts` (`DisplayStore`), `night-schedules.ts` (`NightScheduleStore`)                                                              | `fridgedoor_displays`, `fridgedoor_display_night_schedules`                                                                                                                                                                   | `display/`, `pages/home.ts`, `queries/get-display.ts`, `queries/get-night-schedule.ts`, `components/wall-idle-return.ts`             | [Displays](displays.md)                                                           |
| Weather               | `weather.ts`. `weather` (3)                                                                              | `weather-api.ts`, `weather.ts` (`Weather`), `weather-provider.ts`, `node/weather-provider.ts`                                                              | `fridgedoor_weather_settings`                                                                                                                                                                                                 | `weather/`, `queries/weather.ts`                                                                                                     | [Weather](weather.md)                                                             |
| System                | `health.ts`. `system` (1) in `api.ts`                                                                    | `SystemHandlers` in `api.ts`                                                                                                                               |                                                                                                                                                                                                                               | `queries/get-health.ts`                                                                                                              | [Architecture](architecture.md)                                                   |

The Today page is not an area. `today/today-dashboard.ts` composes calendars,
countdowns, meals, tasks, weather, travel and departure preparation.
`pages/today.ts` adds kitchen timers.

## Shared pieces

### Change stream

`HouseholdChanges` in `household-changes.ts` owns the household's in-process
bus. After a write commits, `notify` publishes `changed`. Every app Store
calls it. `CalendarStore` keeps its own stream for calendar writes, and
`HouseholdChanges.changes` merges the two. `changes.ts` in the domain defines
the `changes` group, and its `stream` endpoint (`GET /api/changes`) sends the
merged stream as server-sent events. In the web app, `services/household-changes.ts` keeps the
connection open, reconnects with backoff and tells pages to refetch.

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
`migrations/kitchen-timers.ts`. Stores import the migration modules to get
them.

### Demo data

`demo-data.ts` seeds a sample household through `Household` and `TaskStore`
and records initialization in `fridgedoor_demo_initialization`.

### Web API client

`services/api.ts` wraps the whole `FridgedoorApi` in one `Api` service. The
35 queries in `queries/` and every Command use it. Commands refresh queries by
naming their classes, as in `invalidates: () => [ListTasks,
ListTaskOccurrences]`. There are no `Query.Tag`s.

## Cross-area dependencies

Every area also depends on Calendars for shared types. The graph leaves those
edges out.

```mermaid
flowchart LR
  feeds[Calendar feeds] --> members[Members]
  feeds --> calendars[Calendars and events]
  calendars --> travel[Travel]
  prep[Departure preparation] --> tasks[Tasks]
  tasks --> prep
  prep --> members
  prep --> travel
  recognition[Task recognition] --> tasks
  meals[Meals] --> lists[Lists]
```

| From                                                            | To                              | Layer          | Reason                                                                                                                                                             |
| --------------------------------------------------------------- | ------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Every area except System                                        | Calendars                       | Domain         | `Id`, `Version`, `Conflict` and `NotFound` live in `calendar.ts`. Of the other 12 domain modules, all but `health.ts` import it                                    |
| Countdowns, displays, kitchen timers, task recognition, weather | System                          | Domain         | `DatabaseUnavailable` lives in `health.ts`                                                                                                                         |
| Departure preparation                                           | Tasks                           | All three      | Uses `PartOfDay`. `DeparturePreparationStore` calls `TaskStore` and also reads task and member tables directly. Preparation checklists complete chores             |
| Tasks                                                           | Departure preparation           | Domain, server | `TaskStore` imports `@fridgedoor/domain/departure-preparation` and `preparation-links.ts`. It updates `fridgedoor_departure_preparation_links` when a task changes |
| Departure preparation                                           | Members, travel                 | Server         | Uses `Household`. `preparation-links.ts` reads `fridgedoor_members` and `fridgedoor_event_travel`                                                                  |
| Task recognition                                                | Tasks                           | Domain, server | Uses `TaskCompletionTarget`. `TaskStore` serves the group                                                                                                          |
| Meals                                                           | Lists                           | Domain, web    | Uses `ListItemText`. Ingredient review adds items to a list                                                                                                        |
| Calendar feeds                                                  | Members, calendars              | Server         | Feed services use `Household`, `CalendarStore` and `SyncScheduler`                                                                                                 |
| Calendars                                                       | Travel                          | Server         | `database.ts` deletes `fridgedoor_event_travel` rows when events are deleted                                                                                       |
| Members                                                         | Tasks                           | Web            | Member edits refresh `ListTasks` and `ListTaskOccurrences`                                                                                                         |
| App shell                                                       | Kitchen timers, tasks, displays | Web            | `components/app-shell.ts` and `components/wall-idle-return.ts` import from `kitchen-timers/`, `tasks/` and `display/`                                              |

## Structural issues

Listed in the suggested order for cleanup.

1. **Shared types live in the calendar domain module.** `calendar.ts` holds
   `Id`, `Version`, `Conflict` and `NotFound`, and also `Member` and
   `IcsFeedAlias`. `DatabaseUnavailable` lives in `health.ts`. Nearly every
   area depends on Calendars for these.
2. **API groups are defined in two ways.** Nine groups are defined in
   `api.ts`: `system`, `members`, `calendars`, `icsFeedAliases`, `events`,
   `google`, `caldav`, `tasks` and `taskViews`. The other eleven are defined
   in their own modules.
3. **Calendar handlers own transactions.** In `calendar-api.ts`, the
   `calendars` handlers for `create`, `update` and `remove` run
   `sql.withTransaction` across `CalendarStore` and `Household`, and `remove`
   also reschedules polling. Another client, such as the planned MCP server,
   would have to repeat that logic.
4. **Tasks and departure preparation depend on each other.** See the
   dependency table. Each reaches into the other's tables or modules.
5. **Two tables have two writers.** `departure-preparation.ts` and
   `tasks/store.ts` both write `fridgedoor_departure_preparation_links`.
   `calendar-travel.ts` and `database.ts` both write
   `fridgedoor_event_travel`.
6. **The server has no service layer above its Stores.** Handlers call Stores
   directly. Some services are named for their role (`TaskStore`) and others
   are not (`Household`, `Weather`, `CalendarTravel`, `GoogleCalendars`). 29
   files sit in the `apps/server/src` root. Only `tasks/` and `lists/` have
   folders.
7. **The web data layer is not split by area.** One `Api` service serves
   every area, and Commands name the queries they refresh. Shared date
   helpers live in `calendar/day-range.ts` and `calendar/calendar-clock.ts`
   and are used by `meals/`, `today/` and `routes.ts`. `routes.ts` and
   `calendar/` import each other.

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
