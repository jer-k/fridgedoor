# Personal routines over HTTP

Tasks → My routine starts with an explicit choice of one household member. It
uses the typed [Tasks and Members API](../packages/domain/src/api.ts), so an
HTTP client can follow the same flow with no browser state.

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

3. Recheck the routine and the local day before writing. Use the step's
   `occurrence.taskId`, `occurrence.occurrenceKey`, and `occurrence.partOfDay`.
   Send the chosen member as `memberId` and set `expectedPersonalSlot` to
   the same member ID in the query for both PUT and DELETE. The server checks
   the precondition inside the write transaction and returns HTTP 409 if the
   task became shared, the assignment or part of day was removed, or the
   member IDs differ. For an Anytime step send `null` as `partOfDay` in the
   PUT body and omit it on DELETE.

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

4. Refetch the routine after either write, including after an uncertain
   response. Update the date at local midnight. A client can also follow
   `GET /api/changes` to refetch on household changes.

For ordinary task-board writes, omit `expectedPersonalSlot`. A PUT can use
`memberId` to credit a member on a shared slot.
