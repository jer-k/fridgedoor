# Personal routines over HTTP

Tasks → My routine starts with an explicit choice of one household member. It
runs on the typed [Tasks and Members API](../packages/domain/src/api.ts), so an
HTTP client can follow the same flow with no browser state.

1. Choose a member from `GET /api/members`. Read `GET /api/tasks` for the
   task definitions and their manual `position`.
2. Read `GET /api/task-occurrences` with the selected member's ID, the board's
   IANA `timeZone`, and the half-open range from today's local midnight to
   tomorrow's local midnight. For December 1, 2026 in Los Angeles, an example is

   ```sh
   curl -fsS -G "$base/api/task-occurrences" \
     --data-urlencode 'from=2026-12-01T08:00:00Z' \
     --data-urlencode 'to=2026-12-02T08:00:00Z' \
     --data-urlencode 'timeZone=America/Los_Angeles' \
     --data-urlencode 'members=ada'
   ```

   Compute both local midnights separately so this also works on dates with a
   daylight saving transition.

3. Keep occurrences with today's returned `day`, `completion: "each"`, and a
   slot whose `memberId` is the selected ID. The filter can also return
   shared and unassigned chores, and overdue carry-forward items can have an
   earlier day. Use Morning, Afternoon, Evening, then Anytime, in manual task
   position order within each part. The first two pending or late slots are
   current and next. Done and skipped slots count toward finished progress.
4. Recheck the day and personal slot before writing. Use the occurrence's
   `taskId`, `occurrenceKey`, and `partOfDay`, and always send the selected
   `memberId`. Set `expectedPersonalSlot` to the same member ID in the query
   for both PUT and DELETE. The server checks the precondition inside the
   write transaction and returns HTTP 409 if the task became shared, the
   assignment or part of day was removed, or the member IDs differ. For an
   Anytime step send `null` as `partOfDay` in the PUT body and omit it on DELETE.

   ```sh
   curl -fsS -X PUT "$base/api/task-completions?timeZone=America%2FLos_Angeles&expectedPersonalSlot=ada" \
     -H 'Content-Type: application/json' \
     --data '{"taskId":"brush-teeth","occurrenceKey":"once","partOfDay":"morning","memberId":"ada","status":"done"}'

   curl -fsS -X DELETE -G "$base/api/task-completions" \
     --data-urlencode 'taskId=brush-teeth' \
     --data-urlencode 'occurrenceKey=once' \
     --data-urlencode 'partOfDay=morning' \
     --data-urlencode 'memberId=ada' \
     --data-urlencode 'expectedPersonalSlot=ada' \
     --data-urlencode 'timeZone=America/Los_Angeles'
   ```

5. Refetch after either write, including after an uncertain response. The
   read provides current progress and the next action. Recalculate the
   range at midnight. A client can also follow `GET /api/changes` to refetch
   on household changes.

For ordinary task-board writes, omit `expectedPersonalSlot`. A PUT can use
`memberId` to credit a member on a shared slot.
