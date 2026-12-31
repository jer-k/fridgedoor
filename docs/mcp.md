# Household MCP server

`@fridgedoor/mcp` is an Effect MCP server in `apps/mcp`. It runs as the separate
`fridgedoor-mcp` Cloudflare Worker and serves stateless Streamable HTTP
(`2026-07-28`) at `/mcp`. Its host-agnostic handler takes an HTTP client and
an API origin. The Worker supplies `FetchHttpClient` and
`FRIDGEDOOR_API_URL`. Every tool uses the typed `FridgedoorApi` HTTP client.
The API owns validation, persistence and concurrency rules.

| Stage | MCP endpoint                                               | App API origin                                     |
| ----- | ---------------------------------------------------------- | -------------------------------------------------- |
| Local | `http://127.0.0.1:1338/mcp`                                | `http://127.0.0.1:1337` by default                 |
| Main  | `https://fridgedoor-mcp.<subdomain>.workers.dev/mcp`       | `https://fridgedoor.<subdomain>.workers.dev`       |
| PR 42 | `https://pr-42-fridgedoor-mcp.<subdomain>.workers.dev/mcp` | `https://pr-42-fridgedoor.<subdomain>.workers.dev` |

The MCP Worker uses `global_fetch_strictly_public` so same-account requests
to another Worker's public `workers.dev` URL can reach it without error 1042. [Cloudflare Preview resource routing](https://developers.cloudflare.com/workers/previews/resources/#service-bindings)

## Connect an MCP client

Run `pnpm dev:cloudflare` and `pnpm dev:mcp` in separate terminals. To use
the Node app instead, run `pnpm dev` and start the MCP Worker with
`FRIDGEDOOR_API_URL=http://127.0.0.1:3000 pnpm dev:mcp`.
The MCP Worker port can be set with `FRIDGEDOOR_MCP_DEV_PORT`.

Use a client that supports the stateless MCP revision `2026-07-28`.

```sh
claude mcp add --transport http fridgedoor-dev http://127.0.0.1:1338/mcp
claude mcp list

codex mcp add fridgedoor-dev --url http://127.0.0.1:1338/mcp
codex mcp list
```

For a PR Preview, substitute the MCP endpoint from the PR comment and use
a distinct connection name. [Claude Code setup](https://code.claude.com/docs/en/mcp) · [Codex setup](https://developers.openai.com/learn/docs-mcp)

## Access and administration

The MCP endpoint is unauthenticated. Anyone who can reach it can read
household data and make changes that the API allows without credentials.
Keep private deployments on a trusted network and use only demo data on
every public Worker, including the base and Previews. MCP rejects requests
with a browser `Origin` header.
It never forwards caller credentials or exposes installation admin tools.

The app server controls `members_create`, `members_update`, `members_delete`
and `household_time_zone_update`. Member and time zone reads stay open.
These rules leave other household tools available without authentication.

- With both `FRIDGEDOOR_ADMIN_EMAIL` and `FRIDGEDOOR_ADMIN_PASSWORD` set
  to valid values, these four tools return `AdminRequired`. Ask the
  administrator to make the change at `/admin` using the browser's HTTP
  Basic authentication prompt.
- If either value is blank, only one is set or the email is invalid, the four tools return
  `AdminForbidden`, even with `FRIDGEDOOR_ADMIN_DEMO=true`. Ask the
  operator to check the configuration.
- With both credentials unset, these four writes remain open. Installation
  administration is disabled unless `FRIDGEDOOR_ADMIN_DEMO=true` explicitly
  opens it for a demo.

Stop on either admin error. Never ask for credentials, pass them to MCP
or try to bypass the restriction.

## Tool contract

Treat external calendars as read-only. The only exceptions are [explicitly approved secondary Google links](calendar-api.md#publish-a-google-test-appointment).
Confirm the exact destination and action with the user before calling
`google_event_create`, `google_event_update` or `google_event_delete`.
Read `calendars_get` for `googleWrites` and `googleLinkId`. Use `calendar_events_get`
for the current version before an edit or delete. Confirm whether the user
means one occurrence or the whole series. Use `scope: "this"` with the
original date or UTC start in `recurrenceId`, or `scope: "series"` without
that field when there are no exceptions. Omit both fields for one-offs.
After an edit or delete conflict, call `calendars_refresh`, then review
`calendars_get` and `calendar_events_get` with the user.
Never broaden the scope or change links on retry. After `GoogleWriteUnconfirmed`
reconcile with `calendars_refresh` and inspect events. Never generate a second
request ID for an uncertain create. The tools do not accept Google credentials.

Before `calendar_events_update`, read `departure_preparation_get`. Pass its
version as `reviewedPreparationVersion` or null for unavailable or unversioned
preparation. Confirm the loss of any links. After a conflict, review both the
event and the [checklist](calendar-api.md#guard-departure-preparation-when-replacing-an-event)
again. Omitting the field skips this extra check.

The server exposes 133 tools with stable snake_case identifiers built from the area and operation.
Each tool takes one object. Fields from the path, query and JSON payload
appear together. Query values use their decoded types, so an array is an
array and a task completion guard is a JSON object.

For `calendar_events_remove_local`, the discriminated removal payload is
under `removal`. For `tasks_reorder`, the array payload is under `order`.
Successes use the endpoint's schema as MCP `outputSchema` and return matching
JSON in `structuredContent`. Array and union roots are wrapped in named
fields, such as `{ calendars: [...] }` or `{ weather: {...} }`.
An HTTP 204 returns `{ ok: true }`.

Call `household_time_zone_get` before computing household-local dates or
making board queries and actions. Use its configured IANA zone for day
boundaries, chore slots and departure preparation. If the setting is null,
use the chosen device's zone or ask the user for that zone if needed.
Calendar and occurrence reads use their explicit time-zone fields.
[Household time zone](household-time-zone.md)

Domain and transport failures set `isError` and return a text block with
the error code, available detail and recovery guidance. `structuredContent`
also includes the code and message, plus allowlisted fields such as a resource
ID or schema issues with field paths when available. Code-mode clients may
throw. After a conflict, refetch and review the current state. Tool descriptions
and annotations identify reads, destructive writes and idempotent operations.

### Retries and result size

Reuse an operation's ID, revision and original arguments when documented.
`household_time_zone_update` takes the observed version and the desired zone
or null. If the outcome is unknown, retry with both original fields. After
`HouseholdTimeZoneMismatch`, read the current setting and refresh the
affected board or checklist before making a new change.
`lists_add_items` uses a stable `requestId`, item IDs and ordered payload.
`tasks_complete` and `tasks_undo` accept the optional completion `guard`
with an `operationId`. `departure_preparation_set_completion` requires an
`operationId`. Timer starts use the timer ID, and timer transitions use the
observed revision. Dinner writes preserve the date, body and revision on
retry. Display appearance writes reuse the display ID, appearance revision,
scheme and palette. Screensaver writes reuse the display ID, screensaver
revision, enabled flag and both intervals. See [displays](displays.md). Announcement creation
reuses the ID and original text. Edits, pin
changes and deletion reuse the original arguments and version. See
[announcements](announcements.md), [lists](lists.md), [dinners](dinners.md), [task completions](task-completions.md),
[departure preparation](departure-preparation.md) and [timers](kitchen-timers.md).

`displays_get_screensaver_capability` reads operator permission for device-local
photos alongside the display's screensaver revision and enabled setting. Local
consent, media and playback state stay on the display. [Capability API](displays.md#private-photo-capability-api)

Meal writes use a stable ID for creation and the last-read revision for
updates. Retry with the original arguments, including which recipe fields
you supplied. On an update conflict, call `meals_get` and review the current
recipe before changing it. See [recipe fields and clearing](dinners.md#meal-library).

`dinners_review_week_groceries` returns exact-text groups with source counts,
active match counts and individually selectable dated sources.
`dinners_commit_week_groceries` adds up to 700 confirmed sources in one
transaction, one item per source. For an unconfirmed commit, keep the
original household-wide request ID and every argument, including array order. After a
stale review, start fresh with empty pantry exclusions and confirm each
omission and selection again. [Weekly groceries](meal-groceries.md#review-a-week-over-http)

`rewards_create` and `rewards_update` accept whole star costs from 1 to 999.
Older prices remain valid for redemption and history.

For `rewards_redeem`, get explicit confirmation of the reviewed member,
reward and cost before spending stars. Retry an unknown outcome with the
original UUID and all arguments. If the review changed, read the reward and
member balance again and confirm before generating a new UUID. [Rewards](rewards.md)

Get separate explicit confirmation for each allowance approval,
decline, credit clearance, offline payment record or correction. Retry unknown outcomes with the same
UUID and arguments. Before setting a chore bonus to zero with
`allowances_set_chore`, approve or decline its pending bonuses. On
`AllowanceReviewRequired`, use `allowances_review` with the returned member ID.
[Allowances](allowances.md)

The household endpoints expose filters and date ranges where available,
with no cursor pagination. Unpaged collections that can grow with household
data include `members_list`, `calendars_list`, `calendar_events_list`,
`tasks_list`, `task_views_list`, `task_recognition_list`, `rewards_history`, `lists_list`,
`list_templates_list`, `meals_list`, `countdowns_list`,
`kitchen_timers_list` and `announcements_list`. Detailed list reads return all items and aisles, and
template reads return all captured lines. Calendar, departure and task
occurrence reads accept time windows, and a day or window can still contain
many rows. `dinners_list` is limited to 31 dates. It and `meals_list` include
complete cooking instructions when saved. Use `meals_get` for a single recipe.
Weekly grocery reviews return seven dates and at most 700 dated lines for a
named list. Feed aliases return all configured aliases.

### Tools by area

| Area                           | Tools                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Announcements                  | `announcements_list`, `announcements_create`, `announcements_update`, `announcements_set_pinned`, `announcements_delete`                                                                                                                                                                                                                                         |
| Calendars                      | `calendars_list`, `calendars_get`, `calendars_create`, `calendars_update`, `calendars_delete`, `calendars_refresh`                                                                                                                                                                                                                                               |
| Events, occurrences and travel | `calendar_events_list`, `calendar_events_get`, `calendar_events_create`, `calendar_events_update`, `calendar_events_delete`, `calendar_events_remove_local`, `calendar_events_edit`, `calendar_travel_get`, `calendar_travel_set`, `calendar_reminder_exception_get`, `calendar_reminder_exception_set`, `calendar_occurrences_list`, `calendar_departures_list` |
| Countdowns                     | `countdowns_list`, `countdowns_get`, `countdowns_create`, `countdowns_update`, `countdowns_delete`                                                                                                                                                                                                                                                               |
| Departure preparation          | `departure_preparation_get`, `departure_preparation_choices`, `departure_preparation_list`, `departure_preparation_change`, `departure_preparation_set_completion`                                                                                                                                                                                               |
| Dinners                        | `dinners_list`, `dinners_get`, `dinners_set`, `dinners_review_week_groceries`, `dinners_commit_week_groceries`                                                                                                                                                                                                                                                   |
| Meals                          | `meals_list`, `meals_get`, `meals_create`, `meals_update` ([recipe fields](dinners.md#meal-library))                                                                                                                                                                                                                                                             |
| Reminders                      | `reminders_get_settings`, `reminders_update_settings`, `reminders_list`, `reminders_act`                                                                                                                                                                                                                                                                         |
| Displays                       | `displays_get`, `displays_update`, `displays_get_night_schedule`, `displays_set_night_schedule`, `displays_get_today_layout`, `displays_set_today_layout`, `displays_get_appearance`, `displays_set_appearance`, `displays_get_screensaver`, `displays_set_screensaver`, `displays_get_screensaver_capability`                                                   |
| Google Calendar                | `google_status`, `google_event_create`, `google_event_update`, `google_event_delete`                                                                                                                                                                                                                                                                             |
| Household time zone            | `household_time_zone_get`, `household_time_zone_update` ([write access](#access-and-administration))                                                                                                                                                                                                                                                             |
| ICS feed aliases               | `ics_feed_aliases_list`                                                                                                                                                                                                                                                                                                                                          |
| Kitchen timers                 | `kitchen_timers_list`, `kitchen_timers_get`, `kitchen_timers_start`, `kitchen_timers_pause`, `kitchen_timers_resume`, `kitchen_timers_cancel`, `kitchen_timers_dismiss`                                                                                                                                                                                          |
| Lists                          | `lists_list`, `lists_create`, `lists_get`, `lists_update`, `lists_delete`, `lists_add_item`, `lists_add_items`, `lists_update_item`, `lists_delete_item`, `lists_get_grouped`, `lists_create_aisle`, `lists_update_aisle`, `lists_delete_aisle`, `lists_reorder_aisles`, `lists_assign_item_aisle`                                                               |
| List templates                 | `list_templates_list`, `list_templates_create`, `list_templates_get`, `list_templates_instantiate`, `list_templates_delete`                                                                                                                                                                                                                                      |
| Members                        | `members_list`, `members_get`, `members_create`, `members_update`, `members_delete` ([write access](#access-and-administration))                                                                                                                                                                                                                                 |
| Tasks                          | `tasks_list`, `tasks_get`, `tasks_create`, `tasks_update`, `tasks_delete`, `tasks_reorder`, `tasks_occurrences`, `tasks_routine`, `tasks_streaks`, `tasks_complete`, `tasks_undo`                                                                                                                                                                                |
| Task views                     | `task_views_list`, `task_views_create`, `task_views_update`, `task_views_delete`                                                                                                                                                                                                                                                                                 |
| Task recognition               | `task_recognition_list`, `task_recognition_set`                                                                                                                                                                                                                                                                                                                  |
| Allowances                     | `allowances_list`, `allowances_review`, `allowances_history`, `allowances_set_weekly`, `allowances_set_chore` ([pending bonuses](allowances.md#http-contract)), `allowances_approve`, `allowances_mark_paid`, `allowances_decline`, `allowances_clear_credit`, `allowances_correct`                                                                              |
| Rewards                        | `rewards_list`, `rewards_create`, `rewards_update`, `rewards_archive`, `rewards_get_member`, `rewards_set_goal`, `rewards_history`, `rewards_redeem`                                                                                                                                                                                                             |
| Weather                        | `weather_settings_get`, `weather_settings_set`, `weather_get`                                                                                                                                                                                                                                                                                                    |

Use `displays_set_today_layout` to opt a display into `rewards-progress`.
The setting is accepted as soon as the API ships. The card and editor row
require a web release with the rewards progress renderer. Refresh older
typed clients before reading or saving the expanded layout. See [Today layout API](displays.md#today-layout-api).

### Excluded API endpoints

Existing display tools still use the public display ID on the trusted LAN.
[Display pairing](display-pairing.md) stays between the browser and the
administrator. Never give a code, browser token or login to an MCP client.

| Endpoint IDs                                                                                                               | Reason                                              |
| -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `admin.access`, `admin.get`, `admin.update`                                                                                | Installation administration and credentials         |
| `displayPairing.start`, `displayPairing.status`, `displayPairing.unlink`                                                   | Browser proof and pairing codes                     |
| `photoLibrary.library`, `photoLibrary.change`, `photoLibrary.upload`, `photoLibrary.thumbnail`                             | Administrator credentials and private files         |
| `wallPhotos.offer`, `wallPhotos.accept`, `wallPhotos.album`, `wallPhotos.slide`, `wallPhotos.stop`                         | Display proofs and private files                    |
| `namedDisplays.list`, `namedDisplays.approve`, `namedDisplays.update`, `namedDisplays.unlink`                              | Administrator credentials and display links         |
| `google.startAuthorization`, `google.completeAuthorization`                                                                | Browser OAuth flow and authorization credentials    |
| `calendars.setGoogleWrites`                                                                                                | Protected administrator approval or revocation only |
| `google.listAccounts`, `google.connect`, `google.disconnect`, `caldav.listAccounts`, `caldav.connect`, `caldav.disconnect` | Account management and credentials                  |
| `google.listCalendars`, `caldav.listCalendars`                                                                             | Require account IDs that tools cannot discover      |
| `calendars.importIcs`, `calendars.exportIcs`                                                                               | Bulk ICS payloads                                   |
| `icsFeedAliases.subscribe`                                                                                                 | Private feed subscription provisioning              |
| `changes.stream`                                                                                                           | Long-lived subscription                             |
| `system.health`                                                                                                            | Operational health check                            |

The calendar API returns source metadata and sync status with feed URLs omitted.

## Skills

Discover these with SEP-2640 `skills/list` and `skills/get`, and read
each `SKILL.md` as a resource.

- `household-basics` for member, calendar and list IDs, announcements, time zones and errors.
- `plan-dinners` for planning dates, saving recipes and sending reviewed meal ingredients.
- `chores-check-in` for checking today's slots, reviewing stars and confirming rewards.

Tools and skills are static for a deployment and advertise private cache hints.

## Add or change a tool

Select the endpoint in the corresponding file under
[apps/mcp/src/tools](../apps/mcp/src/tools/) and provide the stable name,
description, field guidance and operation hints. Declare a field name for a
non-object result or a body that needs nesting. The coverage test requires
every API endpoint to have exactly one tool or an explicit exclusion.
For a new domain error, add recovery advice and allowlist any useful fields
in [tool-error.ts](../apps/mcp/src/tool-error.ts). Otherwise the tool reports
a generic `ApiError`.
Update the tool list here and any affected skills. After editing a skill,
run `pnpm --filter @fridgedoor/mcp embed-skills` and format the generated
module. The package tests verify the embedded bytes against the Markdown.

### Scheduled chore reads

For calendar dates, pass `projection: "calendar"` to `tasks_occurrences`
with local midnight bounds and the board time zone. Omit it for a task
board. Use the [scheduled chore rules](task-completions.md#scheduled-chores-on-calendar)
for completion history and carry-forward. The returned guards work with
the existing `tasks_complete` and `tasks_undo` tools.
