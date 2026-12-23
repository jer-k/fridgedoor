# Departure preparation API

A preparation checklist links existing personal chore slots to one departure.
The server resolves the event start and travel time, validates eligible slots,
and reads each linked slot's completion from the Tasks API's records.
The typed API group is `FridgedoorApi.departurePreparation`. Its schemas are
available from `@fridgedoor/domain/departure-preparation`.

Read the [household time zone](household-time-zone.md) for board projections.
When configured, the zone must match on new links and linked completion
writes. A mismatch returns HTTP 409 `HouseholdTimeZoneMismatch`. Refresh
the setting and checklist before making a new change. An exact retry uses
the original zone.

## Read preparation

| Client method | HTTP route                                                       | Result                                                                                                                                                                                                                                                                                                                                     |
| ------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `get`         | `GET /api/calendars/:calendarId/events/:uid/preparation`         | The event's resolved departure, checklist, totals, and write revisions. An eligible event can have an empty checklist.                                                                                                                                                                                                                     |
| `choices`     | `GET /api/calendars/:calendarId/events/:uid/preparation/choices` | The currently eligible choices, each containing its target and title, plus the event, travel and checklist revisions. Supply `timeZone` and optionally up to 200 `members` to filter the chore assignees.                                                                                                                                  |
| `list`        | `GET /api/departure-preparation`                                 | Checklists with at least one visible item, ordered by departure instant. Use `from` (inclusive), `to` (exclusive) and `timeZone` as with the departures API. `calendars` and `members` filter event calendars and their owners. `assignees` filters checklist slots and updates the totals accordingly. Each filter accepts up to 200 IDs. |

Use the list's `progress` counts and resolved departure for a compact Today
summary, and `items` for a full list. Both checklist reads include
`eventVersion` and `travelVersion`. Match an ordinary departure by calendar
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

When replacing an event or undoing a replacement, [check the reviewed checklist revision](calendar-api.md#guard-departure-preparation-when-replacing-an-event) to avoid dropping a link added by another device.

## Check off or undo a linked slot

Call `setCompletion` with
`PUT /api/calendars/:calendarId/events/:uid/preparation/:linkId/completion`.
Use the checklist's calendar ID, event UID, `eventVersion` and `travelVersion`.
Copy the item's `linkId` into the path and its full `target` into the body.
Copy the item's `status` and `slotVersion` into `observed`, including a null
slot version. Send the board's IANA `timeZone` and a new UUIDv4 `operationId`
for each action. In the top-level `status`, send `done` to check off a
`pending` slot or `pending` to undo a `done` slot. Use the ordinary Tasks
API to manage skipped slots.

The server accepts fresh actions on current links strictly before the
departure instant, using the same leave-by cutoff as `canLink`. It checks
the event and travel versions, link identity, task and member versions,
occurrence key, day part, assignee, and observed slot state in one
transaction. Changes to unrelated links require no new read. A position-only
board reorder preserves the link ID and requires the new task version.

A success returns `linkId`, `status` and `slotVersion`. The Tasks API and
recognition see the same completion, and an undo removes its recognition.
The server publishes a `changed` event after the transaction commits.
Actual transitions through either API advance the slot version, including
undo back to pending. Repeating an unguarded Tasks write that leaves the slot
unchanged retains its slot version and publishes no change. Null versions represent slots without a
recorded transition since migration 21.

Retry a lost response with the same route and payload, including
`operationId`. The server returns the same result while that exact action
is still the last slot transition and the association and revisions remain
current. This retry can succeed after leave-by. A separate action based on
the old observation returns 409, even when another device chose the same
status or the slot has since returned to that status. Other stale writes
return 409, a missing event returns 404, and an invalid payload returns 400.
Refetch the checklist on conflict and let the person choose again.
