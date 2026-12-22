---
name: verify-meals
description: Model-check conditional dinner and recipe writes, weekly grocery receipts and reviewed meal transfers. Use when changing the Meals API, write transactions, editors or grocery dialogs.
---

# Verify meals

A dinner slot and a saved meal have independent revisions. Weekly groceries
bind an explicit selection to seven date slots, referenced recipes, a
destination and pantry omissions. A single-meal transfer sends the reviewed
ingredient text, with active-duplicate skipping at list admission. See the
[dinner plan](../../../docs/dinners.md), [grocery transfer](../../../docs/meal-groceries.md)
and [shared list](../../../docs/lists.md) contracts.

## What is verified

| Property            | What it checks                                                                                                                                                  | Harm if it breaks                                                                                         | `Broken` switch                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `CurrentWrite`      | Dinner and recipe changes require the read revision. The first dinner write starts from an empty slot.                                                          | Another device silently replaces a dinner or recipe.                                                      | `stale-write` allows changes from a superseded revision.                                                       |
| `WritePublication`  | Each actual write publishes once. Exact retries, unchanged saves and rejections publish zero.                                                                   | Connected devices miss an edit or refresh when nothing changed.                                           | `publish-replay` emits an extra event on a replay.                                                             |
| `ResolvedReference` | If a maintenance delete wins, the dinner write reports a missing meal. If the dinner wins, the reference prevents deletion.                                     | Saving a plan with a concurrently removed recipe surfaces a server defect or leaves a dangling reference. | `read-before-delete` uses an unlocked existence read and lets the foreign-key check fail.                      |
| `ReviewedState`     | A weekly commit uses the reviewed revision of each date, the linked recipes, the list name and flat items, and the selected pantry omissions.                   | A household receives groceries for a plan it did not approve.                                             | `skip-review` bypasses snapshot comparison.                                                                    |
| `OrderedLines`      | Each selected source produces its own row in request order, including equal text.                                                                               | Lines go missing or appear in a different order after a successful send.                                  | `reverse-lines` inserts in reverse selection order.                                                            |
| `DurableReceipt`    | Exact delivery returns the saved result even after edits, list deletion or restart. A changed delivery with the same ID conflicts.                              | A lost response produces another add or returns a receipt for a different request.                        | `lose-receipt` loses the result after deletion or restart. `accept-changed` treats a changed body as a replay. |
| `ReleasedClaim`     | A rejected commit leaves its rows and receipt claim unchanged.                                                                                                  | An invalid request strands its ID or leaves stray groceries.                                              | `strand-claim` leaves a claim even after validation fails.                                                     |
| `EligibleLines`     | A selection that includes a pantry-excluded or unknown line adds nothing.                                                                                       | Groceries the user excluded or never saw appear on the list.                                              | `allow-excluded` passes an invalid selection.                                                                  |
| `CommitPublication` | Two copies of a commit add and publish once. A rejection and receipt replay publish zero.                                                                       | A successful send fails to refresh devices or a retry counts as another write.                            | `publish-commit-retry` publishes on a receipt replay.                                                          |
| `ConfirmedPayload`  | The first send uses the destination and lines displayed for confirmation.                                                                                       | A confirmation adds unapproved groceries or sends to the wrong list.                                      | `send-all` posts an excluded line along with the confirmed lines.                                              |
| `ReviewAgain`       | A conflicting revision seen by the dialog or its preflight prevents a first send until the user reviews again. Weekly admission rechecks on the server as well. | The dialog sends after learning the confirmation is stale.                                                | `ignore-refresh` sends against a revision the client has learned is stale.                                     |
| `SameAttempt`       | An unconfirmed retry uses the original ID, destination, revisions and ordered payload.                                                                          | A retry duplicates a transfer or sends it to another list.                                                | `new-attempt` changes the ID on retry.                                                                         |
| `SameMeaning`       | Loading the latest recipe discards choices tied to a different ingredient line.                                                                                 | A pantry exclusion hides a replacement line the household still needs.                                    | `carry-old-pantry` applies old choices to a new revision.                                                      |

## Run it

From the repository root:

```sh
pnpm test --run apps/server/test/dinners apps/web/test/meals
pnpm exec everystate -json -config .agents/skills/verify-meals/Week.cfg \
  .agents/skills/verify-meals/WeekCommit.tla
```

Set `TEST_DATABASE_URL` to run the store, service and HTTP tests on PostgreSQL
in addition to SQLite. PostgreSQL tests isolate their schema. The overlap
fixture holds a real transaction open and observes the contender waiting
through `pg_blocking_pids`. SQLite exercises the same ordering with the
serialized writer. Every model test has 120 seconds. The baseline and
each broken search with only its failed invariant removed must exhaust
with an empty queue.

| Config    | Distinct states | Local WASM time |
| --------- | --------------: | --------------: |
| Writes    |           6,448 |          145 ms |
| Reference |               7 |            4 ms |
| Week      |           6,059 |          255 ms |
| Dialog    |              88 |            5 ms |

The SQL traces use real reads, revisions, rows, receipts and publication
counts. The dialog trace runs the mounted weekly component through the
typed HTTP client and exercises the 15-second timeout. Each trace also
checks that a corrupted observation is rejected at its line.

## Read a counterexample

Set `Broken = "read-before-delete"` in a temporary copy of
`Reference.cfg`. Begin a dinner write while the meal is present, let a
concurrent maintenance delete commit, then deliver the link. The failing
state says `outcome = "defect"`. The real PostgreSQL replay holds the
delete transaction open while the link waits.

For `skip-review`, review a week, edit any one of the seven slots and
deliver the original commit. The first differing stamp can belong to an
empty slot where a peer has since planned dinner. A legitimate retry
takes the stored-receipt path only after a previous commit with the same
key and body.

For `new-attempt`, prepare, send, time out and retry. Compare the two wire
requests, including the original destination, selected order, pantry
order, review version and request ID. The timeout can happen on either
side of the server commit.

## Real bug or modeling error?

Compare the payload and its expected revisions with the rows that the
operation locks and reads. Record a blocked SQL contender separately
from its result and the final stored rows. Compare a weekly response
with the item IDs and text actually in the destination. For retry
mismatches, compare the whole submitted bodies and capture whether
the first request committed before examining UI state. For a stale
dialog, distinguish what its last read observed from a change still
in flight. Add a replay of the actual schedule before changing the
model or shipped behavior.

## Bounds and assumptions

- `Writes` uses two devices, one date, one already-created meal, two
  replacement values and at most three versions per resource. A dinner
  can also be cleared. A device may keep its stale read through later
  writes and deliver that revision repeatedly. The model keeps only the
  latest previous revision for retries. It abstracts individual recipe
  fields into one payload, and does not explore concurrent creation of
  two different library IDs or each create/edit/clear sequence for a meal.
  Existing HTTP tests exercise create retries and omitted recipe fields.
- `Reference` starts with one meal and an empty date. A single
  maintenance delete can occur before or after a link attempt. The
  model treats linking and deletion as ordered at admission, and exposes
  the old unlocked observation through the mutation. It does not
  interleave meal recreation or updates to other references. There is
  no public meal-delete operation.
- `Week` has two reviewers and one household-wide request ID. All seven
  date revisions are distinct fields in the review stamp. A peer can
  edit one field, with recipe, list name and flat items represented
  by separate fields. The source IDs `1` and `2` represent equal text
  on separate lines. Source `3` can be omitted and `4` is unknown.
  The model tries opposite selection orders and exact and changed
  deliveries, including after deletion and restart. It leaves out
  overlapping review of multiple weeks and simultaneous changes to
  several fields. It orders commit at transaction admission and does
  not represent intermediate SQL statements or multi-row lock queues.
  Store replays cover both lock orders, review split across two reads,
  and the changed payload fields. The HTTP tests exercise restart and
  transfers larger than a regular list batch.
- `Dialog` has two destinations, two recipe revisions, one pending
  attempt and one pantry choice. A newer recipe can arrive while the
  dialog is editing, confirming, sending or unconfirmed. The model uses
  one revision symbol for a change the client has observed by its
  preflight. It omits independent query arrival and retry transitions,
  list changes after the send preflight, and overlapping dialog
  instances. The mounted tests exercise exact wire content, observed
  meal and list changes, line reorder, and a server response or commit
  delayed past timeout. Household events, read retries and reconnects
  are covered by [verify-household-changes](../verify-household-changes/SKILL.md).
- List row serialization, batch receipts, exact duplicate skipping and
  list deletion follow the shared list contract. The replays exercise
  those operations as independent contenders for the weekly commit.
  Revisions and IDs are modeled as distinct opaque values.

## Not covered

- SQL failover, transaction uncertainty after losing the database
  connection, process crashes between commit and notification, replica
  lag and direct administrative SQL beyond the one meal deletion.
  Replays use Node SQLite and PostgreSQL.
- UI layout, focus and input cadence beyond the existing component and
  browser regressions. Uncertain requests only survive within the open
  browser dialog. The model assumes a receipt appears once an exact
  retry can reach the server.
- A proof about all three-way PostgreSQL lock queues, arbitrary
  isolation levels, or simultaneous writes outside the application.
  The lock audit and replays use the application's default isolation.

## Fixes found by the model

On PostgreSQL, `setDinner` could read a meal that was still visible while
a concurrent delete held its row lock. The delete committed, the
dinner's foreign-key check returned SQLSTATE `23503`, and the store
raised a defect. The replay reproduced this with an actual delete-first
transaction. The link now takes the dinner-table `ROW EXCLUSIVE` lock
first, then checks the meal using `FOR KEY SHARE` in the same
transaction. A winning delete now returns the documented meal
`NotFound`. A winning dinner leaves its meal protected by the
foreign key. SQLite already serializes these writes.

### Audit findings and owner decisions

- **PostgreSQL lock order.** A new weekly commit claims its receipt ID,
  takes `SHARE` on dinners then meals, and locks the destination row.
  An exact retry waits on the receipt claim before taking any plan or
  list lock. Different IDs can share both plan locks, with the
  destination row serializing writes to the same list. Dinner writes
  take a dinner-table writer lock and can take a meal-key lock. Recipe
  writes only write the meals table. List deletes and ordinary batches
  take the list lock and have no plan-lock dependency. The tested
  application paths have no circular wait. The SQL error boundary
  still raises a defect for a database-reported deadlock. The
  early dinner-table lock prevents a cycle in which a link holds a
  meal-key lock, a delete waits for that key while holding its meal
  table writer lock, and a weekly commit holds the dinner-table
  lock while waiting for the meal table.
- **Absent dates and queueing.** A table-wide `SHARE` covers first
  dinner inserts and meal inserts or deletes as well as updates.
  A dinner writer that holds `ROW EXCLUSIVE` forces the weekly reader
  to wait. If the weekly lock wins, the dinner writer waits before it
  can change the reviewed state. The commit's joined date and meal
  query sees the winning transaction at PostgreSQL's default
  READ COMMITTED isolation.
- **Split reads.** `review` can show a list and plan that did not
  coexist during that read. The replay captures an empty list, adds
  Salt and edits the last date before the plan read. Commit rejects
  while Salt remains. Once the temporary item is removed and the
  observed pair actually coexists, the same review can commit.
  A read-consistent snapshot would remove that transient display
  if the owner wants a stronger review-time guarantee.
- **Review version.** The ordered days include date, dinner revision
  and text or linked meal revision. The list ID and summary revision
  cover renames, including renaming back. The ordered flat item IDs
  and revisions cover order, text and checked state. Aisle placement
  and aisle order are outside the flat read. Adding and removing a
  temporary item can restore the same flat review. Pantry membership
  is order independent for review. The receipt compares both request
  arrays in their submitted order.
- **Two pantry reads.** The weekly preparer checks the no-pantry
  review against the observed digest and compares the two visible
  snapshots after neutralizing pantry flags and the digest. This can
  succeed across different read times with the same visible result.
  An unrelated item can make the pantry response's digest differ
  even when both visible results match. The server still revalidates
  the pantry digest at commit. A change to visible active counts
  between the two reads blocks confirmation in the mounted test.
- **Single-meal send.** The browser checks the pinned meal revision,
  list summary revision and selected text right before its first
  batch. The batch has no meal, dinner or list revision condition.
  A new active match can be skipped, deletion returns a missing list,
  and a rename or recipe edit in the gap can leave a successful batch
  carrying the old reviewed text to the same list ID. A dinner
  reassignment does not change the pinned meal. The contract describes
  the preflight and in-transaction duplicate check. Requiring the meal
  and list to remain current through admission would need a conditional
  server transfer and a decision about whether the dinner slot matters.
- **Timeout and close.** Both sends time out in the browser after 15
  seconds. Exact retry recovers a saved outcome. Closing explicitly
  drops the in-memory attempt while an admitted server request can
  still finish. The dialog warns that items may already be there.
  Checking the original list immediately can precede a late commit.
  Persisting unresolved attempts or adding server-side outcome
  recovery would give the owner stronger protection across visits.
- **Date bounds.** The direct review accepts seven consecutive
  Gregorian dates across months and years. The last legal start is
  `9999-12-25`, ending on `9999-12-31`. The following start is rejected.
  Dinner-list reads use a half-open bound, so the final date is
  accessible by individual read or weekly review. The planner's
  selectable last date is `9998-12-31`, and its final grid includes
  `9999-01-03` within the API range.

### Fault injection

Each row uses a temporary shipped-code edit. Only the named replay or
conformance test ran for the fault, with the fingerprint test excluded.
The SQL tests caught the faults on both engines except the unlocked
reference check, which reproduced on PostgreSQL. All edits were restored.

| Property            | Injected fault                                                                                                  | Detected by                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `CurrentWrite`      | Replaced the first-write insert conflict with an overwrite.                                                     | Two competing first writes.                                                                                                               |
| `WritePublication`  | Called notify in the dinner replay path.                                                                        | The same write schedule with a publication count.                                                                                         |
| `ResolvedReference` | Restored the unlocked existence check.                                                                          | The PostgreSQL delete-first replay returned a foreign-key defect.                                                                         |
| `ReviewedState`     | Bypassed the weekly digest comparison.                                                                          | The write to a previously empty date won, yet the stale commit succeeded.                                                                 |
| `OrderedLines`      | Reversed weekly selection before constructing its rows and receipt.                                             | The overlapping copies replay compared receipt and row order with the approved order.                                                     |
| `DurableReceipt`    | Replaced a replay's stored IDs with an empty result. In a separate run, bypassed the request digest comparison. | Receipt replay after deletion and changed delivery after the same-ID overlap.                                                             |
| `ReleasedClaim`     | Committed the claim when validation rejected, then returned the rejection.                                      | The rollback replay found the provisional claim still present.                                                                            |
| `EligibleLines`     | Removed pantry exclusion from selection validation.                                                             | The invalid selection replay accepted the excluded item.                                                                                  |
| `CommitPublication` | Published from the receipt replay branch.                                                                       | The overlapping copies replay observed a second grocery event.                                                                            |
| `ConfirmedPayload`  | Appended the pantry IDs to the outgoing selection.                                                              | The mounted weekly trace observed an extra selection.                                                                                     |
| `ReviewAgain`       | Skipped single-meal preflight. Separately, skipped comparing the visible snapshots in weekly preparation.       | The mounted single-meal test observed a batch after a recipe edit. The pantry replay entered confirmation despite changed active matches. |
| `SameAttempt`       | Allocated a different weekly request ID at retry.                                                               | The mounted timeout and retry trace observed a changed wire request.                                                                      |
| `SameMeaning`       | Retained ingredient indexes while loading the revised single meal.                                              | The mounted ingredient test could no longer send the replacement line.                                                                    |

## Coverage record

| Model action                                                     | Shipped code and replay surface                                                                                                                                                                                                       |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Read`, `Write`                                                  | `DinnerStore.getDinner`, `setDinner`, `createMeal`, `writeMeal` and their HTTP handlers. Editors capture versions through `draftDinner` and `draftMeal`, then retain failed writes for retry and require review to rebase a conflict. |
| `Check`, `Delete`, `Link`                                        | `setDinner` and its meal check inside the transaction, and the dinner-to-meal foreign key in the migrations.                                                                                                                          |
| `Review`, `Edit`, `Deliver`, `RemoveList`, `Restart`             | `WeekGroceriesService`, `WeekGroceriesStore.commit`, the plan lock, `ListStore.get` and `addReviewedItems`, and the weekly receipt migration.                                                                                         |
| `Choose`, `Exclude`, `Prepare`, `Send`, `PeerEdit`, `LoadLatest` | `WeeklyGroceries` and `IngredientReview` over their typed queries and commands. The weekly preflight compares both reviews. The single-meal preflight checks the selected meal and destination.                                       |
| `Timeout`, `Retry`, `Receive`, `Close`                           | Send commands and each dialog's phase transitions. The web trace records the actual typed HTTP body.                                                                                                                                  |

`apps/server/test/dinners/meals-spec.ts` lists the covered paths.
Its fingerprint hashes paths and normalized file contents and survives
rebases and squash merges. Review any covered change against these action
mappings, rerun the replays and mutants, then record the fingerprint
reported by the test.

**Covered fingerprint:** `sha256:d4e5de2df6307f25d6972064a0011b091ed0b901530a33f27bb5f03d60e6c0c1`
