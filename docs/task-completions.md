# Conditional task completions over HTTP

A client displaying a task can make its next Done, Skip, or Undo conditional on
the state it displayed. Read the board with
`GET /api/task-occurrences?from=…&to=…&timeZone=…`. Each occurrence includes
an opaque `taskVersion` for its definition and assignments. Each entry in
`slots` includes an opaque `slotVersion` for that occurrence, part of day,
and slot. Capture these versions when the user chooses the action. A task
editor's `version` serves a different endpoint.

For a [personal routine](task-routines.md), read `GET /api/task-routine` and
use the equivalent `step.occurrence.taskVersion` and `step.slot.slotVersion`
from `steps`, `current`, or `next`.

Use the slot with the selected member ID for a personal task. Use the slot
with `memberId: null` for a shared task, including when the write names a
member for credit. Copy the named member's `version` from `GET /api/members`
into `actorVersion`. Send `actorVersion: null` when the shared write has no
member. A named member may receive shared credit even when they are outside the
task's assignees.

Read the [household time zone](household-time-zone.md) before constructing
the board's date range or writing a completion. With a configured zone, a
new write from a stale board zone returns HTTP 409
`HouseholdTimeZoneMismatch`. Refresh both the setting and the board.
An exact guarded retry can still return success after the zone changes.

Both completion endpoints accept the same optional `guard` query parameter.
Use a URL-encoded JSON object with all four fields. The generated `HttpApi`
client accepts the object directly in `query.guard`.

```json
{
  "taskVersion": "<version from the occurrence>",
  "slotVersion": "<version from the slot>",
  "actorVersion": "<version from the member>",
  "operationId": "72938a1d-11c0-4ce9-aadb-16f4156beb44"
}
```

## Write and undo

Send the usual `PUT /api/task-completions?timeZone=…&guard=…` with a JSON body
containing `taskId`, `occurrenceKey`, `partOfDay`, optional `memberId` and
`status` (`done` or `skipped`). Success is HTTP 200 with the original
completion payload.

For `DELETE /api/task-completions`, send `taskId`, `occurrenceKey`, `timeZone`,
and `guard` in the query. Include `partOfDay` and `memberId` when applicable.
Success is HTTP 204. Both methods still accept the routine's
`expectedPersonalSlot` parameter, which can be combined with the new guard.

For example, after filling `guard` with an observed version and a new operation
ID, a client can send a shared Undo with a named member.

```sh
curl --request DELETE --get "$base/api/task-completions" \
  --data-urlencode "timeZone=America/Los_Angeles" \
  --data-urlencode "taskId=water-plants" \
  --data-urlencode "occurrenceKey=once" \
  --data-urlencode "memberId=ada" \
  --data-urlencode "guard=$guard"
```

## Conflicts and retries

- Read the [household time zone](household-time-zone.md) before choosing a
  board day. A new action in a different zone returns HTTP 409
  `HouseholdTimeZoneMismatch`. Refresh the setting and board before acting.
  An exact guarded retry can replay a saved result after a zone change.
  Unguarded requests still validate the current board zone. A request that
  leaves the slot unchanged keeps its version and publishes no change.

- If the task, target slot, or named actor has changed, the server returns
  `409 Conflict` with the task ID. This includes an intervening completion
  followed by Undo, even when the slot looks pending again. Refresh the
  occurrence and members and let the user decide whether to act on the new
  state. A rejected write leaves the completion, credit, stars, and change
  stream untouched.
- Generate a new UUID v4 for each intended action. If a response is lost, retry
  the same method, target, time zone, guard, and status. The latest matching
  operation on that slot returns its original success without applying a second
  change. A later transition on the same slot, including one made by a legacy
  client, a routine, or linked departure preparation, expires the retry. The
  task and named actor versions must also remain current.
- Malformed or incomplete guards return HTTP 400. A missing task or a stale
  task revision returns 409 before the server resolves its slots. With a
  current task revision, an invalid part of day, missing or unassigned
  personal member, or invalid occurrence key returns 400. Correct the
  target before sending another request. A valid date that no longer
  identifies the current after-completion cycle returns 409 for a new
  completion. An earlier cycle cannot be undone while a later one has
  activity. The routine's separate `expectedPersonalSlot` check still
  returns 409 on a mismatch.
- Omitting the guard retains legacy behavior, including existing timing
  and cycle rules. Legacy writes
  can still replace an earlier completion. Conditional writes protect actions
  from clients that send an observed guard.

Migration 22 stores the latest revision and, for guarded writes, its retry
receipt. It allocates at most one row when a slot is written. Undone slots
retain their revision so an old pending snapshot cannot become valid again.
A long-running recurring task can therefore accumulate rows in proportion
to the keys it touches. Removing the task removes its revision rows.

A new guarded operation records its own receipt and advances the slot
revision even if the requested status and credit already match. An exact
retry does neither. Use the revision returned by the API for the action
you are taking. A linked preparation checklist has its own revision for
checking off a chore and undoing that change.

## Scheduled chores on Calendar

In any Calendar view, turn on **Show chores** to see scheduled chores
alongside appointments. The choice stays in the Calendar URL
(`chores=show`). Each personal checkbox shows whose slot it changes.
Shared chores have one checkbox. Selecting one of the assignees gives
that person credit for checking it off. With Everyone selected, the
completion is shared. Check the box again to undo. Missed and skipped
slots are read-only. A failed chore read leaves appointments available.

Day and Week show the number of chore checkboxes for the dates on screen
beside **Scroll to now**. Open that list and choose a date to see the work
for that day. Closing the list leaves **Show chores** on. A dot marks a due
time, even when several people have chores at that minute. Choose a timed
chore’s title to jump to its dot. Only the checkbox changes completion.
Chores without a clock time stay in the list. They never reserve time on
the grid or become calendar events. A timed chore with a day part marks
the scheduled clock time. The day part still determines when it becomes late.

Week counts each slot once on its scheduled date. If that date is before the
visible range, overdue work appears once under **Carried forward** on Today.
Changing between three and seven days can move that same slot between its
scheduled date and Today without increasing the count.

People puts individual chores with each person’s appointments. Shared chores
and work up for grabs appear once under **Shared / unassigned**. When you
choose a person, shared work assigned to them stays in that column.

Month shows the number done over the total scheduled for each date.
Shared chores count once. Each person and day part with a separate
checkbox counts separately. Missed and skipped chores stay in the
total. Overdue work counts only on its original date. Open a date in
Agenda to see its chores and check them off or undo them.

Add `projection=calendar` to `GET /api/task-occurrences` for a schedule.
Pass the selected dates as a half-open interval from local midnight to
local midnight in the household zone (or the device zone when unset).
Omit the parameter for the usual Tasks board. Both reads return the same
task and slot guards, apply the same assignee filter and use the same
completion operations. A personal slot belongs to its member. Shared work
has a single slot, even with several assignees.

- Group by the returned `day`. This is the original due date, even when the
  chore was finished early or late. A date-only chore belongs to its local
  date. A timed chore uses its due instant. Day parts stay separate.
- Completed cycles remain on their due dates. The next cycle appears only
  when the current cycle closes. Later activity can still prevent Undo.
- A range containing now also includes older one-offs and cycles with
  unfinished slots or slots finished today. When the due date precedes
  the range, show these slots separately on Today. When both dates are
  inside the range, the due occurrence appears once with all matching slots.
  Do not add a second scheduled count on Today.
- Undated work stays on Tasks. Repeating chores do not carry forward.
  The read creates no calendar events and changes no completion, streak,
  recognition or allowance dates.
