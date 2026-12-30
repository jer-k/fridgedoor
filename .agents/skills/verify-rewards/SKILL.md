---
name: verify-rewards
description: Model-check member star balances, confirmed redemption, durable retries, goals, and account isolation. Use when changing reward transactions or how tasks contribute stars.
---

# Verify member rewards

The reward ledger combines live starred personal completions with durable
purchase receipts. A device sends the balance and catalog versions shown at
confirmation. A committed request ID identifies one purchase even after its
account is gone. See the [reward contract](../../../docs/rewards.md) and
[recognition rules](../../../docs/task-recognition.md).

## What is verified

| Property               | What it checks                                                                                                                            | Harm if it breaks                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `TypeOK`               | Rows, versions, responses and counters stay in their declared domains.                                                                    | The checker can accept impossible rows or responses.                          |
| `ReviewBindsPurchase`  | A new purchase uses the reviewed identity, credited-star epoch and catalog terms. A credit change revises the balance token.              | A confirmation can buy different terms or spend a replacement star.           |
| `NoDoubleSpend`        | A review that has committed cannot commit again. The receipt branch has no debit.                                                         | Two devices can spend twice from one review, even with enough stars for both. |
| `NoOverspend`          | Funds cover the price at commit.                                                                                                          | A purchase can create a shortfall.                                            |
| `RetryReturnsOriginal` | A saved request returns the same receipt. Changing the signed payload conflicts.                                                          | A lost response can hide a purchase or replay another member's request.       |
| `BalanceMatchesLedger` | Earned and spent agree with live credit and current-incarnation receipts. Available stars and shortfall follow from those totals.         | A household can spend nonexistent stars or lose earned credit.                |
| `IncarnationsIsolated` | Replacement accounts have fresh review versions, a new incarnation and no inherited goal. A purchase belongs to the reviewed incarnation. | Reusing a member ID can expose their predecessor's account.                   |
| `RejectionsAreAtomic`  | Rejected requests and exact retries preserve the ledger and change count. Each committed write publishes once.                            | A failed or repeated request can mutate rows or send a spurious signal.       |
| `GoalBindsReview`      | Goal selection uses the current goal version and reviewed active reward. Redemption preserves a goal.                                     | A stale selection can replace the member's goal.                              |

The configs check every invariant with everystate 0.4.13. `Spending` uses two
personal slots and two redemption requests. `Revision` uses one member and two slots with
credit transitions, task and member edits, catalog changes and goal reviews.
`Account` uses two members with goal selection, task deletion and account
re-creation.

## Run it

From the repo root with the pinned tools:

```sh
pnpm verify:model rewards
pnpm exec everystate -json -config .agents/skills/verify-rewards/Spending.cfg \
  .agents/skills/verify-rewards/Rewards.tla
```

Set `TEST_DATABASE_URL` to use a separate
Postgres schema per test alongside SQLite.

- `rewards.test.ts` exhausts each config with an empty queue. It enables each
  `Broken` switch with all invariants, then exhausts the mutated search with
  only the named invariant removed. It also checks the fingerprint.
- `rewards.replay.test.ts` checks actual store versions, receipt payloads,
  row snapshots and committed publication counts. It holds the first write
  open while a second fiber runs. On Postgres the test observes the second
  transaction waiting in `pg_stat_activity` before releasing the first.
  SQLite queues transactions on its single serialized connection.
- `rewards.conform.test.ts` records store reads, responses and SQL completion
  rows. `rewards-trace.ts` projects opaque versions and receipt IDs while
  leaving model-only history unconstrained. It checks a revision run and an
  account run. Changing the purchase's publication count or the replayed
  receipt's cost must fail on the altered line.

## Read a counterexample

Set `Broken = "reuse-version"` in a temporary copy of `Revision.cfg`. Follow
the account's balance version, the credit row and the captured request.

1. `Credit(1,1,"done")` completes a personal slot with no star.
2. `Credit(1,1,"starred")` awards a star and advances the review version.
3. `Observe(1,1)` captures the member and reward review for request 1.
4. `Unstar(1,1)` removes the star. The mutation reuses the earlier token.
5. `Credit(1,1,"starred")` awards a star again. The total matches step 3 and
   the mutation makes the reviewed token match too.
6. `Deliver(1,FALSE)` accepts the old review despite the intervening changes.
   The credited-star epoch detects the stale review.

The real store rotates the balance token on each star transition, including
when the earned total later returns to its earlier value. The ABA replay
expects `RewardReviewChanged` and verifies the SQL rows and notification
count after rejection.

## Real bug or modeling error?

Replay the trace with `rewardsFixture`. Capture the account with
`RewardsStore.getMember`, build the exact request using `redemption`, and
compare `snapshot` or `rows` before and after delivery. For a stale review,
also inspect which ledger inputs changed and whether its version rotated.

- A reproduced violation needs a regression replay and a model mutation
  that represents the old code.
- If a violation cannot be reproduced, inspect the represented transaction
  boundary, read versions and entry-point checks before changing the model.
- For a conform mismatch, inspect the observed action, SQL rows, receipt and
  projected versions at the reported line.

## Does a change touch the verified code?

Review the coverage record for changes to reward pricing, member identity or
lifecycle, recognition eligibility, completion and deletion, optimistic
versions, durable receipts, goals, transaction ordering, or publication.
The fingerprint covers focused reward and recognition code. Changes to
`tasks/store.ts`, `members/store.ts`, `departure-preparation/store.ts`,
`rewards/write.ts`, or the household change signal also require checking
the task-completions coverage record.

## Update the model for an intended change

1. Update the action for the affected transaction and review its preconditions.
2. Update the contract and invariant together if the rule changes. Retain a
   switch that independently falsifies the invariant.
3. Run the model and replay suites. Replay any new counterexample against the
   store.
4. Capture the affected store behavior in a replay or trace. Add an observed
   field to the projection if the changed behavior needs it.
5. Review the action mapping and record the new fingerprint.

## Bounds and assumptions

- The initial catalog has one reward priced at one star. The fixture creates
  the catalog, member accounts and personal once tasks before counting
  changes. Catalog writes can rename and reprice once or archive permanently.
- Workloads use one or two members, one or two task slots per member, and one
  or two immutable redemption requests. Checks explore up to five or six
  committed writes, depending on the workload. An observed request can be
  delivered repeatedly and in either order after capture. For an existing
  receipt the amended delivery represents changing any signed argument.
- UUIDs are abstract tokens scoped to the member account or reward. Token
  allocation is monotonic in the model, including across reincarnation.
  A separate epoch distinguishes star changes with identical totals.
  Named incarnations are represented by member ID and a per-member index.
- A write and its change publication form one step. The model orders device
  observations and atomic transactions. The replay tests exercise real lock
  contention separately. Safety checks require no fairness.
- Task reassignment preserves historical credit. The linked preparation
  transition is represented after its event, member and link checks.
  Plain completion, skip and undo share that ledger projection. Task histories,
  assignment targets and allowance rows are outside the modeled ledger.

## Not covered

- UUID collisions, timing of notification delivery, process crashes between
  commit and publication, driver errors and arbitrary SQL outside the app.
  The HTTP reward suite separately checks durable retries across a restart.
- Arbitrary catalog sizes, multiple concurrently captured goal reviews,
  HTTP decoding and shape validation, and startup concurrency during
  migration. The HTTP reward suite covers migration from an existing star.
- Task schedule validation, linked event and travel preconditions, and
  allowance-removal conflicts. Existing task and preparation suites cover
  those rules. The reward replays make the relevant writes without allowance
  offers or a nonzero allowance balance.
- Browser state, calendar and task response delivery, or progress under
  repeated request interruption.

## Fixes found by the model

The checks and replays passed against the existing store code. The mutation
switches represent hypothetical regressions. The implementation leaves
application behavior and the other suites' fingerprints intact.

## Coverage record

| Model action or observation          | Code                                                                                                                                                                                            |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Init`                               | `migrateRewards`, `MemberStore.create`, `TaskStore.createTask` and `RewardsStore.create` establish the ledger. Migration 29 seeds accounts for existing members.                                |
| `Observe`, `ObserveGoal`             | `RewardsStore.getMember` and `list` return the member, balance, goal and catalog versions.                                                                                                      |
| `Credit`, `Unstar`                   | `TaskStore.setRecognition` and `applyCompletion` add, remove or clear live credit. `DeparturePreparationStore.setCompletion` routes through `applyPreparationCompletion` under the reward lock. |
| `DeleteTask`, `Reassign`             | `TaskStore.removeTask` selects affected starred members before the cascade. `updateTask` and `reorder` change assignees while `liveRecognition` follows historical completion rows.             |
| `Rename`, `DeleteMember`, `Recreate` | `MemberStore.update`, `remove` and `create` revise the name review, cascade credit and accounts, or allocate a new incarnation.                                                                 |
| `CatalogWrite`                       | `RewardsStore.update` and `archive` use `changeReward` to guard and revise the catalog row.                                                                                                     |
| `Deliver`                            | `RewardsStore.redeem` first checks the durable signed request. A new write verifies versions and funds, inserts the receipt and revises the balance.                                            |
| `DeliverGoal`, `ReleaseGoal`         | `RewardsStore.setGoal` guards selection or clearing. Releasing a local review allows a device to refetch and review again.                                                                      |
| `Commit`, `Respond`, `Next`          | `rewardTransaction` locks before running reads and writes. `HouseholdChanges.notify` defers publication until commit.                                                                           |
| Balance and history reads            | `readMember` counts live stars and sums receipts by incarnation. `history` reads durable receipt bodies and can filter by member ID across incarnations.                                        |

### Counted-star paths

| Path                                          | Credit and review behavior                                                                                                              |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `setRecognition` award or remove              | Changes `starred_at` and revises the targeted member in the same transaction. Same-state writes and exact retries publish nothing.      |
| Personal Done                                 | Creates fresh unstarred recognition. A repeated Done preserves the current credit.                                                      |
| Shared Done or Skip                           | No recognition row and no counted star.                                                                                                 |
| Personal Skip replacing Done                  | Revises the starred member and deletes recognition.                                                                                     |
| Personal Undo                                 | Revises the starred member before deleting the completion and cascading recognition.                                                    |
| Guarded, routine and legacy writes            | All enter `writeCompletion` under `rewardTransaction` and use `applyCompletion`. Guard and cycle failures preserve credit.              |
| Linked preparation Done or Undo               | `setCompletion` enters `rewardTransaction` before event or task reads. It delegates credit changes to the same `applyCompletion` paths. |
| `updateTask` or `reorder` changing assignment | Existing personal credit stays with the member on its completion. The live join has no current-assignee predicate.                      |
| Task removal                                  | Revises every member with a starred recognition row for the task before deletion cascades recognition and completions.                  |
| Member removal                                | Deletes their account and recognition by foreign key. Other members' stars stay in their own rows. History keeps old receipt snapshots. |
| Member create or re-create                    | Starts with a fresh incarnation, balance version and goal version. Preserved completion history has no recognition for the new account. |
| Member update and redemption                  | Leave earned stars intact and revise the confirmation token for identity or spending.                                                   |

`rewardTransaction` callers are `RewardsStore`, `MemberStore`, `TaskStore`,
`DeparturePreparationStore.setCompletion` and `AllowancesStore`. They pass
lazy effects with the business reads inside the lock. Ordinary task-view
writes, preparation link edits, and calendar cleanup do not modify completion,
recognition or reward account rows. Demo seeding calls the stores. Migrations
seed the schema and accounts during initialization.

The fingerprint covers `apps/server/src/rewards/{store,write,migration}.ts`,
`apps/server/src/tasks/recognition.ts` and `packages/domain/src/rewards.ts`.
The task suite already fingerprints the large, frequently edited task store,
the preparation and member stores, and the change publisher. Reward replays
pin their ledger effects directly. When intentionally changing a covered file,
review the diff and action mapping, run the suite, and replace the single
fingerprint with the value printed by the test. Run the suite again.

The API accepts prices from 1 through 999 on create and update. The model
uses prices 1 and 2 to exercise affordability and price changes. Existing
catalog and receipt prices still enter the ledger at their original value.

**Covered fingerprint:** `sha256:52a7091968f1f9efbdc1a907ed98d9672db1ee19f1d4528fbfb522966b10f93e`
