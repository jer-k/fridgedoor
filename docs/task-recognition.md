# Task recognition API

Household clients can explicitly award or remove one star for a done personal task slot. A personal slot belongs to an individual assignee on a task completed by each assignee. Shared slots, including those recorded with a member as the actor, and skipped slots are excluded. Completing a task creates zero stars. A star stays with the member recorded on the completion when the task is reassigned.

The `taskRecognition` group in `FridgedoorApi` is available to direct HTTP clients and clients made with `HttpApiClient.make(FridgedoorApi)`. The schemas are exported by `@fridgedoor/domain/task-recognition`. Use the app on a trusted household network. These endpoints share the household API’s unauthenticated access.

| HTTP request                | Typed client method                | Success                               |
| --------------------------- | ---------------------------------- | ------------------------------------- |
| `GET /api/task-recognition` | `taskRecognition.list({ query })`  | `200` with an array of review records |
| `PUT /api/task-recognition` | `taskRecognition.set({ payload })` | `200` with the updated review record  |

The read includes both uncredited completions and credited stars, ordered by most recent completion first. Add `memberId`, `taskId`, or both as query parameters to narrow the results. Each record includes `taskId`, `occurrenceKey`, `partOfDay`, `memberId`, `completionVersion`, `recognitionVersion`, `completedAt`, and `starredAt`. The day part can be `null`. Timestamps are UTC instants. A `null` `starredAt` means the completion has zero stars. Each record with a star timestamp represents one star for its `memberId`.

Send the completion identity and both opaque versions exactly as read, with `starred: true` to award a star or `starred: false` to remove it. The `completionVersion` identifies the recorded completion, including when completions share a timestamp. Each change to the star state returns a fresh `recognitionVersion` for the same completion.

```http
PUT /api/task-recognition
Content-Type: application/json

{"taskId":"put-dishes-away","occurrenceKey":"once","partOfDay":null,"memberId":"ada","completionVersion":"24f9190e-1d31-47e9-85cd-333dc88291c2","recognitionVersion":"5bef61d0-4fb7-473e-91b7-0b10602dfceb","starred":true}
```

An exact retry of the last star transition returns its current record, including the original star timestamp when starred. Concurrent identical requests share the same result. Sending the current versions and the current star state leaves the record unchanged. A missing task returns `404 NotFound`. A write two or more transitions behind is stale even when the desired state matches. A stale write from an earlier transition, an incorrect slot identity, or a completion that is absent or ineligible returns `409 Conflict`. Refetch and review the current completion before attempting another change. Malformed requests return `400`. Database errors on these endpoints return `503 DatabaseUnavailable`.

Successful undo removes the star in the same transaction as the completion. Replacing a done completion with a skip also clears its credit. An undo rejected because a later after-completion cycle has activity leaves the earlier credit in place. Completing a slot again after an undo or skip creates fresh versions with zero stars. Task deletion removes its completion records and their stars.

Deleting a member removes their stars and makes their historical completions ineligible even if someone reuses the ID. Task completion history is preserved. Choose a fresh member ID for a different person. Task slots are still keyed by member ID. If a reused ID is assigned to the same slot, a new done request for the existing completion is a no-op and an explicit task undo can still remove that completion.

Only new personal completions recorded after the recognition upgrade can receive stars. The upgrade leaves existing task history unchanged. Historical member IDs may have been reused, so earlier completions stay out of review, even when a client repeats an old done request. Undoing and completing a slot again creates a new, eligible completion.

Subscribe to `GET /api/changes` and refetch review records after `ready` or `changed`. Star additions and removals signal a change after commit. Retries, unchanged requests and rejected writes leave the stream silent. Completion and undo continue to use the existing task endpoints and change notifications.

Explicit stars also count toward [member reward balances](rewards.md).
Removing an existing credit after a redemption can create a shortfall.
