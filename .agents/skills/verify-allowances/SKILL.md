---
name: verify-allowances
description: Model-check household allowance earnings, ledger postings, durable retries, account lifetimes, and web confirmation. Use when changing allowance rates, postings, task bonuses, or the shared write lock.
---

# Verify allowances

An allowance represents money owed. Earnings and adjustments append signed
integer minor units to one member incarnation's ledger. A receipt
acknowledges the exact reviewed write and records the resulting balance.
The [allowances contract](../../../docs/allowances.md) describes how to use
the ledger.

## What is verified

| Property              | What it checks                                                                                                                                 | Harm if it breaks                                                                      | `Broken` switch                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `Balances`            | The active balance equals the sum of its entries and every receipt records its own ledger prefix.                                              | A member can be paid the wrong amount.                                                 | `wrong-receipt` adds one unit to the captured receipt.                                                                                     |
| `EarningOnce`         | A resolved earning key stays claimed through later actions.                                                                                    | Multiple reviews can double what is owed.                                              | `double-earning` lets a late approval claim the same key.                                                                                  |
| `ReviewedPosting`     | A fresh posting matches its captured version, amount and account.                                                                              | A stale approval or settlement changes money the household did not confirm.            | `ignore-review` accepts stale or amended arguments. `ignore-completion` accepts an approval reviewed before the chore was completed again. |
| `OriginalReceipt`     | An exact delivery repeats its receipt and changed arguments conflict.                                                                          | A lost response makes a committed write look rejected.                                 | `lose-retry` rejects the original request after its first commit.                                                                          |
| `LinkedAdjustments`   | Declines append an equal linked offset in the same commit. Reversals have unique predecessors and a chain nets to zero or its original amount. | Declining can create a debt or reversing a correction can change the same money twice. | `omit-offset` posts only the earning.                                                                                                      |
| `SafeLifetimes`       | Member deletion requires zero balance and no pending earning. Reuse starts fresh.                                                              | Deleting a member loses an unpaid earning or debt.                                     | `remove-unsettled` bypasses the removal check.                                                                                             |
| `AtomicPublication`   | Each committed write publishes once. Rejections and exact retries leave the ledger and publications alone.                                     | Other devices can miss changes or react to a write that never happened.                | `publish-rejection` publishes the first rejected delivery.                                                                                 |
| `WeeklyEarnings`      | A closed week has the rate from its effective date and a claimed week stays out of review. The open week is unavailable.                       | A rate edit can retroactively change an earning.                                       | `edit-open-week` applies the change one Monday too soon.                                                                                   |
| `WeeklyReview`        | A rate edit requires its reviewed target Monday, schedule revision and zone.                                                                   | An initial rate can be saved in the wrong zone during a settings change.               | `ignore-zone-lock` lets a stale fallback zone reach the first save.                                                                        |
| `ChoreSnapshot`       | The first eligible completion fixes title and price, undo hides its pending bonus, and eligible recompletion restores it.                      | A household can lose a bonus or pay a new rate for work already done.                  | `reprice` replaces the snapshot on eligible recompletion.                                                                                  |
| `PendingBonusEnabled` | Turning a bonus off requires resolving every live, unposted earning for the chore.                                                             | A later undo and recompletion can hide the waiting bonus.                              | `disable-pending-bonus` lets a positive bonus go to zero while review is pending.                                                          |
| `TaskLifetime`        | Task removal cannot discard a pending bonus.                                                                                                   | Removing a task loses an earning.                                                      | `drop-task-offer` removes the task even when review is pending.                                                                            |
| `DialogBindsReview`   | A new request uses the snapshot shown in the dialog.                                                                                           | Confirmation can pay or approve something that changed behind the dialog.              | `send-refetch` sends the latest background review.                                                                                         |
| `DialogRetry`         | An uncertain request resends the same wire payload and request ID.                                                                             | A repeat payment can look like a different request.                                    | `change-retry` changes the request ID.                                                                                                     |
| `FreshRequest`        | A new confirmation gets its own request ID.                                                                                                    | A new selection or amount can collide with an earlier request.                         | `reuse-request` reuses the previous ID on a fresh confirmation.                                                                            |

`AllowanceLedger` has four configs. `Race` explores competing approvals,
declines, payments, undo and member lifetimes. `Redo` adds completing an
undone chore again, which gives its earning a new version. `History` spends its
request budget on reversing a decline twice. `Credit` reaches a negative
balance by correcting an already paid earning and then explores
settlement. `AllowanceWeekly` represents local weeks and rate reviews.
`AllowanceChore` models a completion slot through edits, undo,
recompletion and task reuse. `AllowanceDialog` models captured browser
drafts separately from server authorization.

## Run it

From the repo root, with the pinned tools:

```sh
pnpm vitest run apps/server/test/allowances apps/web/test/allowances
pnpm exec everystate -json -config .agents/skills/verify-allowances/Race.cfg \
  .agents/skills/verify-allowances/AllowanceLedger.tla
```

Set `TEST_DATABASE_URL` for both SQLite and isolated PostgreSQL schemas.
Model tests require an empty search queue in each config and in every
mutant run with only the target invariant removed. SQL replays hold real
writes open on separate fibers. PostgreSQL checks the blocked backend
before releasing the holder. SQLite queues the contender on its
serialized connection. Conformance tests check real SQL entry amounts,
links, balances, publications, receipts, conflicts and browser wire
requests. Each trace rejects a corrupted observation on the altered line.

Native Everystate exhaustive searches on the implementation machine:

| Config    | Distinct states | Seconds |
| --------- | --------------: | ------: |
| `Race`    |          20,694 |   0.366 |
| `Redo`    |          13,968 |   0.222 |
| `History` |             309 |   0.047 |
| `Credit`  |           2,023 |   0.093 |
| `Weekly`  |         291,062 |   3.064 |
| `Chore`   |             874 |   0.072 |
| `Dialog`  |           1,647 |   0.043 |

## Read a counterexample

Set `Broken = "disable-pending-bonus"` in a temporary copy of `Chore.cfg`.
Complete a chore with a positive bonus, then edit its bonus to zero while the
earning waits for approval. `PendingBonusEnabled` fails. The other Chore
invariants exhaust all 906 states with that invariant removed.

Set `Broken = "ignore-zone-lock"` in a temporary copy of `Weekly.cfg`.
Device 1 observes a rate in the fallback zone. The household changes its
zone before the rate write is admitted. The stale review still saves and
`WeeklyReview` fails. In SQL the body of the rate save used to begin
while the zone update was still open. The new write lock orders the reads
and makes the old zone's review fail.

For a receipt example, set `Broken = "wrong-receipt"` in `Race.cfg`.
Observe a candidate and deliver approval. Its receipt should equal the
total of the ledger through that posting. The mutation has an extra minor
unit in the receipt even though the ledger has the correct entry.

## Real bug or modeling error?

Check the request at capture, again at delivery, and the receipt, ledger
entries and publication count after commit. Inspect the account
incarnation and compare candidate IDs and versions separately. For a zone
or clock issue, record the reviewed dates, saved zone and clock at lock
release. For a browser issue, compare the displayed confirmation text
with the exact request body sent by the typed API client.

A reproduced violation needs a regression replay and a switch for the
old behavior. When a trace diverges, check the first altered line.
Conformance uses opaque IDs mapped to trace-local integers. It uses receipt
order to number entries and SQL predecessor links to trace reversals.
History order can differ from insertion order.

## Bounds and assumptions

- The ledger uses one live member ID, two incarnations and two earning
  slots priced at one and two units. The request slots stand for captured
  deliveries from two devices. Each slot represents one request ID, with
  an original and an amended delivery. An exact redelivery can be late
  or follow a lost response. `Race` has three IDs. `Redo` has two, for a
  stale approval and a fresh one, and completes each slot again once. `History` has three
  for one decline and two linked corrections. `Credit` has four for
  earning, payment, correction and credit clearance.
- One model delivery posts one earning at a time. SQL tests exercise
  multi-selection rejection, atomic rollback after an intermediate
  insert, and a batch of earnings at different rates.
- The weekly model has five successive local Mondays, three edits at
  rates 0, 1 or 2, two captured reviews and one household zone change.
  Four weeks cannot reach a rate that turns on, off and on again in
  different closed weeks. Weeks advance monotonically. SQL replays cover the DST boundary,
  a household zone different from the saved zone, and clock rewinds.
- The chore model has one slot, two task lifetimes, two titles, three rates
  and up to four completion or undo transitions per lifetime. It keeps the
  first snapshot and the eligible completion state independently. SQL
  replays exercise separate slots, real edits and stale completion versions.
  The model starts with a new chore. Old databases can already have a waiting
  bonus with a zero rate, and an exact zero save keeps that setting.
- The browser model has three review snapshots, two confirmation drafts
  and up to two distinct writes. The same snapshot number represents the
  candidate ID, version and amount, or the complete settlement balance and
  version. Browser tests inspect the wire fields and dialog amounts directly.
- A commit models one serialized logical write. SQL's shared lock can touch
  its singleton tuple on a review or a retry. Logical snapshots check
  ledger, input and publication changes.

## Not covered

- The model assumes a monotonic calendar week. Persisting a floor for wall
  time, invalidating operations during clock uncertainty, or deciding how
  to account for an erroneously early clock jump needs a product policy.
- Exhaustive searches stop at the explicit request, edit, time and lifetime
  bounds. They check safety. Eventual delivery, browser scheduling and
  eventual user review are outside the state space.
- Durability across process restart is covered in the allowances HTTP
  tests. The model abstracts database I/O failures and the gap between SQL
  commit and a process-local change notification. Worker runtimes share the
  production store. These replays exercise the Node SQLite and PostgreSQL
  drivers.

## Fixes found by the model

The household zone writer originally locked only the settings row. With
the zone transaction held open on PostgreSQL, the first rate save could
read the previous default and complete independently. Both now acquire
the shared reward/allowance lock before reading. The replay fails with
the old writer because the contender finishes while the zone transaction
is open. With the fix it waits, then rejects the captured review.

### Audit findings and owner decisions

- Task completion, undo, creation, edits, reorder and removal take the
  shared lock. The departure checklist completion takes it in its caller
  before using the task store's preparation path. Member writes and
  allowance writes also take it before resource reads. Time zone updates
  now follow the same order. A task can be unassigned, switched to shared
  completion, or moved to a different schedule or day part without
  discarding its previously recorded eligible completion.
- Turning off a positive bonus waits for approval, decline or undo of every
  live, unposted earning for the chore. The check takes the same write lock
  as completions and postings. Replays exercise both orders with a held
  completion or approval transaction. After undo and a save to zero,
  recompletion creates no live candidate. Re-enabling the bonus does not itself
  reprice or reinstate that completion. Another undo and eligible
  recompletion restores the original title and amount. Positive rate changes
  preserve the original price.
- A saved schedule closes at Monday midnight in its own zone using calendar
  dates. The fall DST replay crosses a 169-hour week. Repeated writes to
  the same future Monday replace its rate. An unchanged rate is a no-op
  after version validation and keeps the existing version, effective date
  and publication count. A fresh review across Monday produces a new
  version even if the amount matches.
- A backward clock step can hide a previously visible week. The replay
  closes October 26 at 250, schedules 500 for November 9, then rewinds
  before October 26. Saving the latest amount of 500 returns the November 9
  rate unchanged. Saving 750 overwrites October 26 and it reappears at
  750 with a new version. Rewinding again lets removal discard that
  pending week. Posted entries and receipts survive a rewind. Decide whether
  to persist a per-account closed-week floor or block retroactive schedule
  edits and removal until the clock is trusted. A durable floor needs a
  policy for forward clock errors and how to establish its initial value.
- `ensureAccounts` writes a missing legacy account inside locked list
  and review transactions. Modern member creation and the original
  migration supply accounts. The repair is idempotent and silent. In
  posting or removal it shares the write transaction, so a failure rolls
  it back. History reads never repair accounts.
- PostgreSQL returns `SUM(BIGINT)` as a decimal string through the
  installed driver. Individual `BIGINT` entries read as bigint.
  Node SQLite returns the integer sum as a number in the safe range.
  Posting checks every running balance before insert, and the test proves
  rollback when a batch crosses the ceiling after its first insert.
  A full payment at the ceiling is exact on both drivers. Imported or
  manually edited rows outside the supported range would need a separate
  validation and recovery policy.
- History sorts tied timestamps by descending entry ID. That gives
  a stable order with no chronological meaning within a tie. A decline
  keeps the earning and offset in receipt order, with the same reason and
  earning ID, and later corrections follow predecessor links. The web
  exposes the chain tip by those links. Decide whether a future history
  view should group linked entries or introduce a persisted posting order.

### Fault injection

Each row changed one shipped behavior temporarily. The specified replay
or conformance test failed and the source was restored before the next
fault. These runs excluded the fingerprint test.

| Property      | Shipped fault and observed failure                                                                                                                                                                                                                                                             |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1             | Added one unit to the returned balance. Ledger conformance rejected the first receipt.                                                                                                                                                                                                         |
| 2             | Omitted the persisted earning ID. The competing approval succeeded.                                                                                                                                                                                                                            |
| 3             | Skipped candidate version validation. The stale batch posted. Skipped settlement version validation separately. The stale payment at an unchanged balance posted.                                                                                                                              |
| 4             | Rejected saved requests instead of decoding the receipt. The exact replay failed.                                                                                                                                                                                                              |
| 5             | Changed the amount of the decline offset. The linked reversal conformance run failed.                                                                                                                                                                                                          |
| 6             | Scheduled a rate for the open week. The DST replay saw an earning a week early.                                                                                                                                                                                                                |
| 7             | Replaced the captured price on recompletion. The replay returned five units instead of four.                                                                                                                                                                                                   |
| 8             | Ignored the nonzero-balance removal guard. The member deletion succeeded. Reversed the task-removal guard separately. A task with a pending bonus could be deleted.                                                                                                                            |
| 9             | Notified after returning a saved receipt. The race counted an extra publication.                                                                                                                                                                                                               |
| 10            | Regenerated the retry ID. The lost-response replay could not retrieve the original payment. Reused a fixed ID for fresh confirmations. The changed-selection replay saw the same ID. Reading the latest balance at confirmation posted the peer balance instead of rejecting the stale review. |
| Pending bonus | Removed the check when saving zero. A bonus could be turned off after the held completion committed.                                                                                                                                                                                           |
| Zone lock     | Restored the old transaction wrapper. The PostgreSQL contender finished while the zone holder was still open.                                                                                                                                                                                  |

## Coverage record

| Model action or observation                            | Code                                                                                                          |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `Observe`, `Deliver`, `Commit`, `Previous`, `Reject`   | API payload schemas, `AllowancesStore`, the shared lock and the receipts and entries tables.                  |
| `Remove`, `Recreate`, `Undo`, `Redo`                   | Member and task stores, removal guards, task recognition, completion revisions and offer snapshots.           |
| `Advance`, `ChangeZone`, `Save`, `Claim`               | `weekStart`, weekly candidate calculation, `setWeekly`, the household time zone store and posted earning IDs. |
| `Edit`, `Complete`, `Claim`                            | Task edit, bonus setting and `recordAllowanceCompletion`.                                                     |
| `Open`, `Confirm`, `Refetch`, `Lose`, `Retry`, `Close` | `AllowanceSettings`, amount formatting and the allowance queries.                                             |
| SQL and web conformance                                | `allowances-trace.ts`, `allowances.conform.test.ts` and `allowances-dialog.conform.play.test.ts`.             |

The coverage file list is in `apps/server/test/allowances/allowances-spec.ts`.
The fingerprint hashes paths and contents with LF line endings. Review
affected models and replays before replacing it.

**Covered fingerprint:** `sha256:eaafbed323d6314b6f8af2475e03ed26b69ad3f8f214b686e0f321ae79b2a0b3`
