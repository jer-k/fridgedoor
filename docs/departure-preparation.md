# Departure preparation API

A preparation checklist links existing personal chore slots to one departure.
The server resolves the event start and travel time, validates eligible slots,
and reads each linked slot's completion from the Tasks API's records.
The typed API group is `FridgedoorApi.departurePreparation`. Its schemas are
available from `@fridgedoor/domain/departure-preparation`.

## Read preparation

| Client method | HTTP route                                                       | Result                                                                                                                                                                                                                                                                                                                                     |
| ------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `get`         | `GET /api/calendars/:calendarId/events/:uid/preparation`         | The event's resolved departure, checklist, totals, and write revisions. An eligible event can have an empty checklist.                                                                                                                                                                                                                     |
| `choices`     | `GET /api/calendars/:calendarId/events/:uid/preparation/choices` | The currently eligible choices, each containing its target and title, plus the event, travel and checklist revisions. Supply `timeZone` and optionally up to 200 `members` to filter the chore assignees.                                                                                                                                  |
| `list`        | `GET /api/departure-preparation`                                 | Checklists with at least one visible item, ordered by departure instant. Use `from` (inclusive), `to` (exclusive) and `timeZone` as with the departures API. `calendars` and `members` filter event calendars and their owners. `assignees` filters checklist slots and updates the totals accordingly. Each filter accepts up to 200 IDs. |

Use the list's `progress` counts and resolved departure for a compact Today
summary, and `items` for a full list. Match an ordinary departure by calendar
ID, event UID and original recurrence key. Event details and choices return
`Available` for an eligible event. Once its leave-by time passes, existing
items remain readable and can be unlinked, and `canLink` becomes false.
`Unavailable` carries one of `cancelled`, `recurring`, `allDay`,
`floatingTime`, `ambiguousTime` or `noTravel`. A deleted or unknown event
returns 404. The ordinary departures API still includes supported recurring
departures independently of preparation.

Preparation accepts nonrecurring UTC events and zoned events with a unique
local start. Recurrence dates, exceptions, detached instances, repeated local
times and nonexistent local times are outside this scope. A choice identifies
one unfinished personal slot of a one-off chore with `each` completion.
The occurrence key is `once`, the part of day is explicit (null for an
unsectioned chore), and the assignee is explicit. The task occurrence service
projects choices up to the departure in the board's time zone, including
unfinished overdue chores. Shared slots, completed and skipped slots, and slots
already linked to another active checklist are ineligible.

Each checklist includes the same `eventVersion` and `travelVersion`
as the corresponding row from `GET /api/departures`. When combining reads,
match both revisions along with the calendar ID, UID, recurrence key and
departure instant. Discard mismatches even when the title and time look the
same. A rename or a travel reset can invalidate links before a delayed response
arrives. The underlying chores stay in Tasks.

## Change a link

Send `PUT /api/calendars/:calendarId/events/:uid/preparation` with the
`eventVersion`, `travelVersion` and checklist `version` from the preceding
read. The first checklist version is null.

- To add a slot, set `change` to `{ "_tag": "Link", "target": …, "timeZone": … }`.
  Copy the exact `target` and reuse the board time zone from the choices
  request. After locking the chore and member, the server reads the current
  time and uses it to check slot eligibility. If that time is at or past
  leave-by, a new link returns 409 and leaves the checklist intact.
- To remove a slot, set `change` to `{ "_tag": "Unlink", "linkId": … }` using the
  current checklist. Unlinking remains available after leave-by and leaves the
  chore and its completion intact.

A change returns the new checklist `version` and the affected `linkId`.
An exact retry of the most recent change can return the same result after
leave-by while its revisions are still valid.

A stale revision, a slot that became ineligible, or a slot that was linked
elsewhere returns 409. Invalid payloads and unsupported targets return 400.
Refetch on a conflict. Clients can also refetch on `changed` events from
`GET /api/changes`, including after a canonical task completion or undo.

Links capture the event, travel, chore and member revisions. A board reorder
through `PUT /api/task-order` preserves current links for each task whose
assignees and day parts stay the same, including tasks shifted by another
task's move. The link ID stays the same and the target carries the new task
version. Refetch before writing. A link request using the old task version
returns 409, even if it replays the last link operation.

Other revision changes invalidate the corresponding links, even when an
edit only changes display details. Clearing and then restoring travel, rescheduling, or
reusing an event UID, task ID or member ID cannot restore a link. An
unchanged authoritative refresh preserves the links. Event and calendar
deletion removes their links and leaves the chores intact.

A checklist is a read-only view of chore completion. Drill into the
existing Tasks surface to act on a chore. Preparation exposes no completion
write because the ordinary Tasks write does not accept a departure link
and task definition as joint preconditions. `pending` means the linked
slot is unfinished, `done` and `skipped` are the canonical slot states.
