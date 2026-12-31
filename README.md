# fridgedoor

A home calendar, planning and chores hub for the browser, phones, tablets and
wall-mounted displays. It is built with [Effect](https://effect.website) v4 and
[Effect UI](https://github.com/Effect-TS/effect/tree/main/examples/ui).

See the [product roadmap](docs/ROADMAP.md) for what works today, which features need
private setup, work in progress and possible next steps.

## Getting started

```sh
mise install      # Node 26 + pnpm 12 (see mise.toml)
pnpm install
pnpm dev          # http://localhost:5173, also reachable on your LAN
```

The server stores data in SQLite at `apps/server/data/fridgedoor.db` by
default. Use `:memory:` for a temporary SQLite database. To develop against
local Postgres, run `docker compose up -d postgres`, then set
`DATABASE_URL=postgres://fridgedoor:fridgedoor@localhost:5432/fridgedoor`.
Use the same URL for `TEST_DATABASE_URL` to run the Postgres integration tests.

Keep the server on a trusted network. To name your household and restrict
member and time-zone changes, configure [household administration](docs/admin.md)
on the server and open `/admin` over HTTPS. Choose **Guided setup** to name
your household, choose a time zone, add members and connect calendars.
Calendar management and other shared features remain open.

See `apps/server/.env.example` for the remaining server settings.
`CALENDAR_TABLE_PREFIX` names the calendar store tables and their migration
history. `CALENDAR_ICS_MAX_BYTES` limits ICS uploads and external calendar
responses in bytes and defaults to 10 MiB.

External calendar requests block private-network destinations, including on
redirects and when resolving hostnames. Set `CALENDAR_ALLOWED_HOSTS` to a
comma-separated list of exact hostnames or IP CIDRs for trusted LAN or
Tailscale calendar servers, for example `calendar.home,100.72.4.5/32`. Tailscale IPv4
addresses use the blocked `100.64.0.0/10` range. A hostname entry permits
any current address for that hostname. A CIDR entry permits addresses in
that range. Each redirect destination is checked independently.
`CALENDAR_ICS_ALLOWED_HOSTS` is a legacy alias. Entries from both settings
are combined. See [CalDAV setup](docs/caldav-setup.md) for connecting an account.

## Today

Open **Today** to see the calendar and chores for the current day in the
[household time zone](docs/household-time-zone.md). If it’s unset, the display uses its own time zone.
Use **Filter by person** to see a household member’s calendars and their own or shared
chore checkboxes. Choosing a person adds `?member=<id>` to the Today URL so the selection
survives reloads and can be shared. Choose **Everyone** to clear the filter.
If a refresh fails temporarily, the display keeps the content it already has. See [Read outages](docs/read-outages.md).
Use `/today?density=wall` on a wall display to feature the next timed event, or an ongoing
event when there’s nothing coming up. The remaining agenda includes all-day plans and
other events still in progress. Select an event to see its details. Calendar and household
changes appear automatically as the display stays open.

Private Node installs can opt in to household weather through the
[weather API](docs/weather.md).

Check a chore to mark it done and uncheck it to undo. Chores assigned to each person
have one checkbox per assignee. Shared chores have one checkbox for the household.
Unfinished one-off chores and current after-completion cycles carry forward when overdue.
Skipped or missed slots appear with their status. Open the task board for scheduling,
assignment changes, or skip and undo-skip actions.

On Tasks, open **My routine** and choose a household member to see their personal
steps for today in order. See [Personal routines over HTTP](docs/task-routines.md)
for the API flow.
See [Conditional task completions over HTTP](docs/task-completions.md) for
version guards on Done, Skip, and Undo.

### Wall display

In **Settings → Display**, choose which page and layout open from home on this
browser. See [Display preferences](docs/displays.md) for the direct API.

**Return to Today when idle** is independent of the launch page and starts off. With wall density, Calendar, Tasks, Lists and Meals return to the household’s
Today screen after two minutes of inactivity, keeping the wall layout and selected
task view. Open menus, dialogs, and ongoing edits pause the timer. Closing them
starts a fresh two-minute period.

## Calendar

Open **Calendar** to browse the household schedule. **Agenda** lists one day’s events.
**Day** and **Week** show events by time. Week starts on Monday on wider screens and
shows three consecutive dates at a time on phones. Swipe the schedule sideways or use
the date controls to move between periods. Select a date heading to list its events,
including overlapping appointments.

**People** shows one day in columns named for household members. Events follow their
calendar’s owner. **Everyone** also shows ownerless calendars under **Shared / unassigned**.
Within each column, all-day events come first and overlapping busy appointments are marked.
During a repeated hour, clock labels include UTC offsets to distinguish the two times.
On narrow screens the columns wrap into rows. Open a specific day with
`/calendar?calendarView=people&date=2026-12-12`.

**Month** shows complete weeks, including dates from adjacent months. Swipe or use the
month arrows to browse. With a date focused, press Page Up or Page Down to move to the
corresponding date in the previous or next month. Select a date or its overflow count to open
that date in **Agenda**. **Jump to date** opens the chosen date in the current view.

Select a person to see their calendars, or choose **Everyone** for the household schedule.
Select an event to read its details. Open pages refresh when the household calendar changes.

Turn on **Show chores** to see dated chores alongside appointments. Month shows
progress for each date. Open a date in Agenda to complete a chore or undo it.

Open a timed event to set [travel minutes](docs/calendar-travel.md). Today shows
when to leave and tracks [preparation](docs/departure-preparation.md) for that
departure using existing personal chores.

Choose **Add event** on Calendar to save an event to a local calendar. **Repeat**
defaults to **Does not repeat**. Choose daily, weekly on the start weekday, monthly
on the start day of the month, or yearly on the start month and day. Repeats skip
months or years without that date, such as February for a monthly event on the 31st.

New timed events use the household time zone or, if unset, the device’s zone. Repeats follow the original local
start time and carry forward the original elapsed duration. If a later start falls
in a skipped daylight-saving hour, it moves forward by the clock change. A later
start in a repeated hour uses the earlier instant. If the first start or end falls
in a skipped or repeated hour, choose a different time. For an all-day event,
**Last day** is the final date on which it appears.

Open a local event’s details and choose **Edit event**. A timed event saved in a
named zone opens in that zone. For a series created with a repeat preset, choose
the scope before editing.

- **This event** starts with the selected occurrence, including any individual edit.
- **This and following** starts at the originally scheduled slot and applies the
  new schedule from there. Earlier occurrences keep their schedule.
- **All events** starts with the first occurrence and applies the changes across
  the series.

**Location** and **Notes** are optional on create and edit. Notes support multiple
lines of plain text. Clear either field in the scope you want to change. To edit
these fields from a script, see the [Calendar API examples](docs/calendar-api.md).

Broader edits preserve individual changes and cancellations. If a schedule change
would move or remove an exception, the drawer asks you to keep the schedule or
edit a single occurrence. Imported events, series with imported exceptions, and
rules with custom limits or other advanced settings are read-only. This includes
the earlier segment of a series after a split, which has an end date. Manual ICS
imports always receive a `DTSTAMP` field, which also makes events stamped by another
API client read-only.

Use **Delete event** for an eligible local one-off or **Cancel this occurrence**
for one occurrence in a supported series. **Delete entire series** shows how
many edited and cancelled occurrences will be removed. Each action asks for
confirmation in the editor. See [Calendar removal and direct API use](docs/calendar-removal.md).

If another device changes an event while you edit it, the drawer keeps your draft.
Copy any changes you want to keep, then cancel and reopen the event to see the latest
revision.

Share a specific day and person with a link such as
`/calendar?date=2026-12-12&calendarView=month&member=ada`. Use `calendarView=day` or
`calendarView=week` for a time grid. With no date, Calendar follows the same day as Today.
**Today** clears the date and resumes following the display at midnight.
The person filter travels between Today and Calendar. Omit `member` for Everyone or add
`density=wall` for the wall layout.

## Calendar settings

Open **Settings → Calendars** to create a local calendar. Give it a name and
colour, choose a time zone or keep the suggested one, and choose a household
member or **No owner**. Use **Change owner** on a local calendar or existing ICS
subscription to reassign it or remove its owner.

ICS feeds and [CalDAV calendars, including iCloud](docs/caldav-setup.md), are
read-only. [Google calendars](docs/google-setup.md) start read-only. An administrator
can enable writes for eligible secondary calendars. Choose **Add to Google** to
publish an event or [move or resize](docs/moving-events.md) an eligible appointment.

An ICS subscription shows its sync status and last successful sync. Choose
**Refresh now** to check the feed, including when automatic sync is paused. If
the check fails, the previously synced events stay available while you retry.
See the [ICS subscription API](docs/ics-subscriptions.md) for the HTTP contract.

If a calendar changes while you're editing its owner, Settings
shows the current owner and keeps your selection. Choose **Keep my selection on
this version**, then **Save owner** to apply it to the version you reviewed.
If the server is unreachable, keep Settings open and retry when it reconnects.

## Task recognition

Open [Review stars](docs/household-star-review.md) in Settings to award or
remove a star for a completed personal chore. Members can set goals and redeem
stars for [rewards](docs/rewards-ui.md). See the [task recognition API guide](docs/task-recognition.md)
for the endpoints and retry behavior.

## Interface design

Use the [Orchard design system](docs/design-system.md) to plan and review a
screen. The [component library](docs/component-library.md) covers implementation.
Run `pnpm storybook` and open **Foundations** to try the
spacing and type scales. **Library / Overview** shows the full collection.

## Code quality

Run `pnpm check` from the repo root before submitting changes. It runs
`pnpm format:check` (oxfmt), `pnpm lint` (oxlint), `pnpm typecheck` (TypeScript
and strict Effect diagnostics via Effect TSGo), and `pnpm test --run` (Vitest).
For changes to a modeled component, run its [local verification](docs/ci.md#local-formal-verification)
separately, for example `pnpm verify:model carousel-rotation`.
Use `pnpm format` to apply formatting. The general and Effect anti-slop rules
and their tests live in [tools/oxlint/anti-slop](tools/oxlint/anti-slop).

See [Web architecture](docs/web-architecture.md) for where to put web code,
the [domain map](docs/domain-map.md) for existing files and
[AGENTS.md](AGENTS.md) for project commands and conventions.

## License

[MIT](LICENSE)
