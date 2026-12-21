---
name: verify-task-completions
description: Model-check household task completion rules and check real TaskStore traces against the model. Use before and after any change to task completion, undo, conditional writes, slot revisions, credit, or after-completion cycles.
---

# Verify task completions

- **A guard captures what the device saw.** Capture the task, slot, and
  named actor versions for Done, Skip, or Undo, and give each intended
  action its own operation ID. A shared slot can be completed with or
  without a named actor. A stale observation conflicts even if a subsequent
  Undo made the slot look pending again.
- **An exact retry uses the latest receipt for its slot.** It returns the
  original success while the task and named actor versions remain current.
  It leaves the slot revision, credit, stars, and publication count intact.
  Changing the payload with the same receipt conflicts. An intervening slot
  transition, including an unguarded write or linked preparation, expires the
  retry. A fresh guarded write records a revision and receipt even when the
  status and actor already match.
- **A successful transition updates credit with the completion.** A done
  personal slot earns credit. Skipping or undoing that completion removes
  its credit and any star. A rejection leaves the modeled rows and
  publication count intact.
- **A cycle waits for every slot.** Done and skipped both count as finished.
  The next due date is the later of the last finisher's recorded board-local
  date plus the interval and the previous due date plus one day. A new
  conditional completion needs the current cycle. Undo conflicts when a
  later cycle has activity.

This folder holds a TLA+ model checked with
[everystate](https://github.com/mattzcarey/everystate) 0.4.13. For the HTTP
contract and the routine's additional personal-slot precondition, see
[conditional completions](../../../docs/task-completions.md) and
[personal routines](../../../docs/task-routines.md).

## What is verified

| Property                       | What it checks                                                                                                                                 | Harm if it breaks                                                                         |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `TypeOK`                       | The modeled row fields, outcome, cycle, clock, versions, and counters stay within their declared ranges.                                       | The search can accept a state with an invalid revision or other impossible value.         |
| `ExactlyOnce`                  | Each captured guarded operation writes at most once.                                                                                           | A retry can advance the revision or publish another change.                               |
| `NoStaleWrite`                 | A guarded success requires current task and actor versions and, for a fresh write, the current slot version.                                   | A device can overwrite a peer's action using an outdated board.                           |
| `RetriesExpire`                | A replay can use only a receipt at the slot revision immediately following the one the request observed.                                       | A retry can report success for a completion another write has superseded.                 |
| `LatestRetryReturnsSuccess`    | An exact retry with current task and actor versions and the latest receipt succeeds without changing rows or publishing.                       | A lost response can appear to be a conflict or repeat an already committed effect.        |
| `RejectionsAreAtomic`          | A rejected guarded request leaves the modeled rows and change count intact.                                                                    | A failed write can alter completion, credit, stars, or the change stream.                 |
| `RetryBindsPayload`            | A request that changes the status under the same stored operation ID is rejected.                                                              | One action's receipt can be used to get success for a different action.                   |
| `AdvancesAfterAllSlots`        | The current cycle moves beyond the most recent cycle with activity, or the initial cycle, exactly when all its slots are finished.             | A member's unfinished slot can disappear or the next cycle can fail to appear.            |
| `NextDueDate`                  | A finished cycle advances to the later of the previous due date plus one day and the last local finish day plus one day, the modeled interval. | A late finish can produce an early next cycle, or an early finish can reuse a cycle key.  |
| `RejectsOldCycleCompletion`    | A fresh guarded Done or Skip can write only to the current cycle.                                                                              | A delayed action can overwrite a historical slot's receipt and publish a spurious change. |
| `RejectsUndoWithLaterActivity` | Undo cannot write to an earlier cycle while a later cycle has activity.                                                                        | Reopening an earlier cycle can undermine a cycle that someone has already started.        |

All three configs declare every invariant. Each exercises a different workload.

- `Guarded.cfg` uses one shared one-off slot, with optional named credit and
  a single possible task or member edit. All writes are guarded.
- `Mixed.cfg` uses one personal one-off slot, with one competing write
  represented by `Legacy` and the option to star earned credit.
- `Cycles.cfg` uses two personal slots, advancing board-local days, and up
  to two unguarded Done requests for the current cycle.

## Run it

From the repo root with the repo's Node and pnpm versions:

```sh
pnpm vitest --run apps/server/test/tasks/task-completions
```

These tests also run in `pnpm check`.

- `task-completions.test.ts` runs all configs, requires the search queue to
  empty, and flips each `Broken` switch in isolation to confirm the named
  invariant can fail. It checks the coverage fingerprint.
- `task-completions.replay.test.ts` drives the real `TaskStore` through
  concurrent writers, retries, task and member edits, routine and linked
  preparation undo, and cycle conflicts. The replay helper compares
  snapshots across a rejection, including separate preparation revisions,
  recognition rows, reward balance versions, and post-commit notifications.
- `task-completions.conform.test.ts` calls everystate `conform` on real runs
  against `Mixed.cfg` and `Cycles.cfg`. The trace converter reads observed
  state from SQL snapshots, board and member reads, responses, and counted
  change publications. It maps opaque revisions to indices and operation
  IDs to the two modeled requests. A deliberately corrupted change count
  must produce a mismatch at that delivery. Both store suites run on
  SQLite and also on an isolated Postgres database when
  `TEST_DATABASE_URL` is set.

Use the CLI to print a full trace when an invariant fails.

```sh
pnpm exec everystate -config .agents/skills/verify-task-completions/Cycles.cfg \
  .agents/skills/verify-task-completions/TaskCompletions.tla
```

Add `-json` for machine-readable output. Exit status 12 indicates a safety
violation. To inspect an intentional failure, copy the relevant config,
set `Broken` to the switch value, and keep only the corresponding
`INVARIANT`, as the test does.

## Read a counterexample

Read the action and its parameters on each state, then follow the affected
slot's revision and receipt, the current cycle, the response, and
`changes`. With `Broken = "old-cycle"` in `Cycles.cfg`,
`RejectsOldCycleCompletion` fails along this path:

1. `Legacy(1,1,1,"done","ordinary")` marks Ada's slot Done through
   `TaskStore.complete` without a guard. Sam still has a pending slot.
2. `Observe(1,1,1,1,"done")` captures Ada's current slot version for a
   fresh guarded Done while cycle 1 is current.
3. `Legacy(1,2,2,"done","ordinary")` marks Sam's slot Done. All slots
   are finished, so the board advances to cycle 2.
4. `Deliver(1,FALSE)` sends Ada's delayed request. The task, member, and
   slot versions still match. The old `applyCompletion` branch treated the
   matching status and actor as a reason to skip the current-cycle check.
   It stored operation 1 as the receipt, raised Ada's slot revision from 1
   to 2, and published a third household change.

The corrected branch returns `Conflict` at step 4. The replay test also
checks the exact retry of a guarded request that finishes a cycle, which
returns success with the original receipt.

## Real bug or modeling error?

Replay the path with `completionFixture` in
`task-completions.replay.test.ts`. Use `observe` to capture the guard,
`write` to submit it, `TestClock.setTime` for board-day changes, and
`snapshot` to inspect the resulting state.

- If it reproduces, keep the regression test and fix the code against the
  documented property.
- If it fails to reproduce, find the code or fixture detail that makes the
  step impossible and check the model's guard and effect against it.
- For a conform `mismatch`, inspect the reported line, its recorded action
  and state, and the checker result. Check the projection against the real
  response and snapshot before changing the model. Preserve observed
  fields that distinguish the disputed behavior.

Keep the property and workload intact while diagnosing a failure. If the
contract changes, document the intended rule before changing the invariant.

## Does a change touch the verified code?

Check the coverage record when a change affects the completion contract,
board or routine versions, guard validation, slot revisions and receipts,
member edits, cycle calculation, credit and stars, linked preparation
writes, or the transaction and notification boundary. Check it also when
changing the model, trace tests, or everystate version.

The fingerprint test runs in `pnpm check` and prints the new value when
any covered file changes, including edits outside the modeled paths. Diff
against the commit that recorded the current fingerprint before replacing
it. Use full history to locate that commit, then compare the files listed
in the coverage record.

## Update the model for an intended change

1. Change the action or helper that represents the code you changed. Keep
   each completion transaction as one step.
2. For an intended contract change, update the property description and
   invariant together. Make sure a `Broken` switch still demonstrates a
   failure of the changed rule.
3. Run the tests. Replay a failing trace against the store.
4. Exercise the new behavior in a replay or a recorded conform run. Extend
   the trace projection if the changed behavior needs a new observation.
5. Review the action mappings and record the new fingerprint.

## Bounds and assumptions

- The model has one task, one Anytime part of day, two possible members,
  and two captured guarded operations per config. Shared actions can name
  either member or no member. Personal actors match their slots.
- Only `Guarded` permits a version edit. It can edit the task or one
  member once. Each observed operation holds its original versions and can
  be delivered repeatedly in any order after capture. An amended delivery
  is tested only with a matching receipt and changes only the status.
- One-offs use a single key. Cycles have two slots and three writable due
  dates, represented by 1 through 3. The computed current cycle may reach 4. The board clock runs from day 0 through 2 in one zone and the
  recurrence interval is one day. Day 0 precedes the first due date.
- The completion transaction is atomic in the model. Concurrency is the
  ordering of observations, transactions, and redelivery. The model counts
  change publications, including a successful unguarded no-op, and treats
  publication as part of the same step.
- A model row combines completion, revision, retry receipt, and personal
  credit. `pending` represents an absent completion, with a revision
  retained after Undo. Opaque versions are modeled as counters,
  operation IDs as indices, and the latest receipt is per slot.
- `Legacy` in `Mixed` represents one competing ordinary, routine, or
  preparation write whose own receipt the model does not track. The
  preparation branch is limited to transitions between pending and done
  after its separate checks. `Star` can star earned credit in `Mixed`.
- `applied` and `violations` are model bookkeeping. All shipped configs
  set `Broken = "none"`. The checker explores safety invariants with
  deadlock checking disabled and no fairness assumptions.

## Not covered

- HTTP decoding, invalid target shapes, the routine's
  `expectedPersonalSlot` rejection paths, and changes to the household
  time zone or retries across those changes.
- Calendar recurrence keys, missed or late display states, multiple parts
  of day, and cycle behavior after changing the schedule or assignments.
- Deletion of a task or member, reuse of an operation ID on different
  slots, and signature changes beyond status. The code signs the full
  completion request fields.
- Preparation's event, link, time-window, and revision checks. Its write
  enters the model after those checks.
- Unstarring, recognition's own retry and version rules, and reward
  balances or redemption. The model tracks earned or starred personal
  credit.
- Database lock acquisition, rollback on driver failures, network and
  subscriber delivery timing, and liveness. The store tests cover selected
  real transaction interleavings and compare committed effects.

## Fixes found by the model

`TaskStore.applyCompletion` now checks that the cycle is current for a new
guarded Done or Skip even when the stored status and actor already match.
Previously that path could replace the slot's receipt and publish a
household change in a finished cycle. An exact retry returns the original
success before this check. The store replay also exercises the legacy
same-payload no-op on the historical slot.

## Coverage record

| Model action            | Code                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Init`                  | The fixture creates members with `MemberStore.create` and a task with `TaskStore.createTask` on a migrated database. It resets the publication count with empty completion and revision tables for the task.                                                                                                                                                                                                                        |
| `Observe`               | `TaskStore.occurrences` and `routine` use `readVersionedOccurrences` to return the observed task version and slot revisions. `MemberStore.list` supplies named actor versions. The device captures those values and an operation ID in a guard.                                                                                                                                                                                     |
| `EditTask`              | `TaskStore.updateTask` uses `versionedTable.update`, so `observedTaskVersion` changes and the old guard conflicts. The task write publishes through `HouseholdChanges`.                                                                                                                                                                                                                                                             |
| `EditActor`             | `MemberStore.update` commits a new member version and publishes a change. `checkCompletionGuard` compares that version for the named actor.                                                                                                                                                                                                                                                                                         |
| `AdvanceDay`            | The clock advances independently. `applyCompletion` reads `Clock.currentTimeMillis` and stores the completion's local day in the supplied board zone.                                                                                                                                                                                                                                                                               |
| `Star`                  | `TaskStore.setRecognition` awards a star to live personal credit, revises the reward balance version, and publishes after commit. The modeled action starts with earned, unstarred credit.                                                                                                                                                                                                                                          |
| `Deliver`               | The Complete and Undo HTTP handlers pass the guard to `TaskStore.complete` or `undo`. `writeCompletion` locks the task inside `rewardTransaction`. `applyCompletion` checks the task version, and `checkCompletionGuard` checks the actor and slot versions or resolves the latest signed receipt. A new write validates the cycle, records its revision and effects, and publishes through `HouseholdChanges.notify` after commit. |
| `Legacy`                | The ordinary path is `TaskStore.complete` or `undo` without a guard. Routine writes use the same store methods with `expectedPersonalSlot` and can use a guard of their own. Linked preparation calls `applyPreparationCompletion` from `DeparturePreparationStore.setCompletion` after its checks. A transition through any of these paths replaces the prior task slot receipt.                                                   |
| `Next`                  | The choice of the steps above represents the possible ordering of device requests, edits, clock changes, and stars at transaction boundaries.                                                                                                                                                                                                                                                                                       |
| `Transition`, `Write`   | `applyCompletion` detects repeated status and actor, writes or deletes completion and credit, and records revisions with `slotRevisions.set`. Its cycle paths clear the finish marker on Undo or preserve it with `preserveCycleFinish`.                                                                                                                                                                                            |
| `CycleError`, `Current` | `applyCompletion` calls `validCompletionKey` for the applicable requests and checks for a later row on Undo. `currentCycle` and `cycleFinisher` compute the current key from the recorded finish.                                                                                                                                                                                                                                   |
| Trace conversion        | `completionTrace` in `task-completions-trace.ts` projects recorded snapshots and store responses for everystate `conform`.                                                                                                                                                                                                                                                                                                          |

A personal Done also calls `recordAllowanceCompletion` in the completion
transaction with the new recognition version. Allowance postings and removal
guards are outside the model. The store replay checks that an exact retry and
a fresh guarded attempt on a closed cycle preserve the original bonus and
publish no additional change.

Files covered, in fingerprint order:

- `apps/server/src/tasks/store.ts`
- `apps/server/src/tasks/slot-revisions.ts`
- `apps/server/src/tasks/occurrences.ts`
- `apps/server/src/tasks/versioned.ts`
- `apps/server/src/tasks/api.ts`
- `apps/server/src/members/store.ts`
- `apps/server/src/changes/household-changes.ts`
- `apps/server/src/rewards/write.ts`
- `apps/server/src/departure-preparation/store.ts`
- `packages/domain/src/tasks.ts`

**Covered fingerprint:** `sha256:56dee8f818a4f9d8f4ce6a162689b3cae7c4bf10e38940dff11435aad796a273`

To record a new fingerprint:

1. Confirm that the covered code still matches the model action by action.
2. Run the targeted tests and verify that the fingerprint is the only failure.
3. Replace the line above with the printed value. Keep exactly one such line.
4. Run the targeted tests again and confirm they pass.

`coverageFingerprint` in `task-completions-spec.ts` hashes the ordered
path and contents pairs with SHA-256 after normalizing line endings.
