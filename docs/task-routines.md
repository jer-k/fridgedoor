# Personal routines over HTTP

The Tasks page has **Board**, **My routine**, and **Streaks** tabs. On Board,
the view menu shows the current grouping and holds saved views, Add view, and
Edit view. A link such as `/tasks?view=by-time-of-day` still opens Board in that
saved view. Switching tabs keeps the Board selection and URL.

The tabs stay open while the Board saves. While My routine saves a step, a
press on another tab or on **Change person** is followed once the save
succeeds. It is forgotten if the save fails.

My routine starts with an explicit choice of one household member each time
you open the tab. It uses the typed [Tasks and Members API](../packages/domain/src/api.ts), so an
HTTP client can follow the same flow with no browser state.

Read the [household time zone](household-time-zone.md) first. Use the selected
device's zone only when the setting is null. On HTTP 409
`HouseholdTimeZoneMismatch`, reload the setting and routine before choosing a
new action. Only an exact guarded retry can replay across a zone change.

1. Choose a member from `GET /api/members`.
2. Read that member's routine for a plain `YYYY-MM-DD` date and the board's
   IANA `timeZone`.

   ```sh
   curl -fsS -G "$base/api/task-routine" \
     --data-urlencode 'memberId=ada' \
     --data-urlencode 'day=2026-12-01' \
     --data-urlencode 'timeZone=America/Los_Angeles'
   ```

   The server reads from local midnight through the next local midnight,
   including on daylight saving transitions. `steps` contains only the chosen
   member's personal slots on the requested date. The server orders them by
   Morning, Afternoon, Evening, then Anytime, using the manual task order in
   each part. `current` and `next` are the first two pending or late steps.
   Each is `null` if no step is available for that position. The suggested
   order guides the routine screen. Other clients can still complete a
   personal step out of order.

   `progress.finished` counts done and skipped steps. `progress.total` counts
   all returned steps, including missed steps on past dates. A missed step
   cannot be current or next. An overdue one-off carried forward on the board
   keeps its earlier date and stays out of today's routine.

   Every entry in `steps`, `current`, and `next` includes
   `occurrence.taskVersion` and `slot.slotVersion`. Both versions come from
   the same snapshot as the step's details and status and match the versions
   for that occurrence and personal slot in `GET /api/task-occurrences`.

3. Capture those versions when the user chooses an action. When rechecking
   the routine and local day before writing, compare both displayed versions
   against the fresh step. If either changed, show the refreshed routine and
   let the user choose again. A Done followed by Undo changes `slotVersion`
   even when the step has the same ID and its `slot.at` is `null` again.

   Copy the displayed versions into the [completion guard](task-completions.md),
   using the chosen member's `version` from `GET /api/members` as `actorVersion`
   and a fresh UUID v4 as `operationId`. Use the step's
   `occurrence.taskId`, `occurrence.occurrenceKey`, and `occurrence.partOfDay`.
   Send the chosen member as `memberId` and set `expectedPersonalSlot` to
   the same member ID in the query for both PUT and DELETE. The server checks
   `guard` and `expectedPersonalSlot` independently inside the write transaction
   and returns HTTP 409 if either fails. `expectedPersonalSlot` requires the
   supplied `memberId` to match the expected member and the task to still
   have that member's personal slot for the specified part of day.
   For an Anytime step send `null` as `partOfDay` in the PUT body and omit it on
   DELETE.

   Set `done_guard` and `undo_guard` to the JSON guard for each separate action.
   The Done response contains the completion. Refetch the routine and
   build the Undo guard from the finished step in that new snapshot.

   ```sh
   curl -fsS -X PUT "$base/api/task-completions" \
     --url-query 'timeZone=America/Los_Angeles' \
     --url-query 'expectedPersonalSlot=ada' \
     --url-query "guard=$done_guard" \
     --json '{"taskId":"brush-teeth","occurrenceKey":"once","partOfDay":"morning","memberId":"ada","status":"done"}'

   curl -fsS -X DELETE -G "$base/api/task-completions" \
     --data-urlencode 'taskId=brush-teeth' \
     --data-urlencode 'occurrenceKey=once' \
     --data-urlencode 'partOfDay=morning' \
     --data-urlencode 'memberId=ada' \
     --data-urlencode 'expectedPersonalSlot=ada' \
     --data-urlencode 'timeZone=America/Los_Angeles' \
     --data-urlencode "guard=$undo_guard"
   ```

4. Refetch the routine after either write. If the reply was lost, you can
   first [retry the identical request](task-completions.md#conflicts-and-retries)
   with its original guard and operation ID. Update the date at local
   midnight. A client can also follow
   `GET /api/changes` to refetch on household changes.

For ordinary task-board writes, omit `expectedPersonalSlot`. A PUT can use
`memberId` to credit a member on a shared slot.

## Personal chore streaks

My routine shows the selected member’s current streak, best streak and whether
today qualified. Open the **Streaks** tab to see the same
information for every member.

Read `GET /api/task-streaks` with the board's IANA `timeZone`. Use the
household's configured zone, or the selected device's zone if unset. Send
`memberId` to read one current member, or omit it for all current household
members. The typed method is `tasks.streaks({ query })` and the MCP tool is
`tasks_streaks`.

```sh
curl -fsS -G "$base/api/task-streaks" \
  --data-urlencode 'timeZone=America/Los_Angeles' \
  --data-urlencode 'memberId=ada'
```

```json
{
  "today": "2026-12-01",
  "streaks": [{ "memberId": "ada", "current": 2, "best": 4, "todayQualified": false }]
}
```

A day qualifies when the member has at least one live personal Done with
that recorded completion date. Multiple completions on one day count once.
Stars are independent. Skips, shared completions and historical records
without live [recognition](task-recognition.md) do not qualify. Records
from before recognition was introduced cannot identify the current member
reliably and are excluded. Deleting a
member removes their eligibility. Reusing their ID starts a new streak.

Consecutive dates form a run. The current length is the run ending today if
today qualified, or the run ending yesterday while today is still open.
The best length is the longest run in the remaining history. Undo, replacing
Done with Skip, or deleting a chore can shorten either count if the change
removes the last qualifying completion for a day. A completion on an
overdue chore qualifies the day it was finished. Reassignment leaves the
recorded credit with the person who did the chore.

The server derives `today` from its clock in the requested zone. Past
completions retain the calendar dates recorded when they were made,
including after a change of board time zone. A day ahead of the board
after a westward move can extend the best run. It cannot qualify today or
extend the current run until the board reaches that date. Date adjacency follows the
calendar across daylight saving changes. A member with no qualifying
history has zero for both counts. An unknown member filter returns
`404 NotFound`. A database read failure returns `503 DatabaseUnavailable`.
Refetch after local midnight and when `GET /api/changes` signals a change.
