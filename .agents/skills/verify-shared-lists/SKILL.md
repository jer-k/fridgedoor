---
name: verify-shared-lists
description: Model-check shared list writes, idempotent retries, aisle placement, template snapshots, and web drafts. Use when changing the Lists API, store, or write commands.
---

# Verify shared lists

Two devices can edit one household list while HTTP requests or responses are
delayed. The [lists contract](../../../docs/lists.md) uses conditional
revisions and stable create IDs. Exact single-create retries return the
current record if it still exists. An exact batch retry returns its original
receipt even if its items have changed or been removed.

## What is verified

| Property               | Check                                                                                                                            | Harm                                                                | `Broken` switch                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `CurrentVersion`       | A conditional write admits only the reviewed version. The model uses the full item payload and two readers.                      | An edit can silently undo another phone’s check.                    | `stale-item` skips item admission.                                                                                     |
| `ReservedItem`         | Late deliveries cannot revive an item after deletion. Store replays also exercise deleted copies.                                | A deleted item reappears.                                           | `revive-item` admits a create over the tombstone.                                                                      |
| `ReservedList`         | Late list creation cannot reuse a deleted ID.                                                                                    | A deleted list comes back.                                          | `revive-list` admits a creation over the list tombstone.                                                               |
| `EmptyDeletion`        | A list with a committed item survives a racing delete. A winning delete blocks later additions.                                  | An acknowledged addition disappears.                                | `delete-nonempty` deletes a list with an item.                                                                         |
| `OncePublished`        | A changed operation produces one publication. An unchanged value, rejection or replay produces zero.                             | Other devices miss a write or refresh for a replay.                 | `publish-replay` emits a second event on retry.                                                                        |
| `OriginalReceipt`      | An exact batch replay uses the original receipt. Changed content conflicts.                                                      | A lost response can duplicate or misreport ingredients.             | `forget-receipt` substitutes an empty result after a removal.                                                          |
| `AtomicOrder`          | A batch appends in request order or leaves the existing items intact.                                                            | A failure leaves stray items, or paste order changes.               | `partial-batch` leaves the prefix on conflict. `reverse-batch` reverses the insert order.                              |
| `SkipActive`           | A batch in skip mode consults the current unchecked text.                                                                        | Two overlapping transfers add the same active text.                 | `ignore-active` ignores an existing unchecked match.                                                                   |
| `CompletePlacement`    | A grouped read accounts for the flat read’s items. A deleted aisle leaves its items unassigned.                                  | An item vanishes from shopping view.                                | `orphan-placement` leaves the item pointing to the removed aisle.                                                      |
| `IndependentRevisions` | Moving an item preserves its item version. Store replays also verify the name, item and catalog revisions alongside that move.   | An unrelated action rejects a valid edit or check.                  | `couple-revisions` revises the item while assigning it.                                                                |
| `ReviewedDeletion`     | An empty list delete uses the reviewed catalog revision when it is required.                                                     | A user removes aisles they did not review.                          | `ignore-catalog` skips catalog admission.                                                                              |
| `ReservedAisle`        | Late aisle creation cannot reuse a deleted aisle ID.                                                                             | A deleted aisle comes back.                                         | `revive-aisle` admits a creation over the aisle tombstone.                                                             |
| `ExactAisleOrder`      | An order contains each active aisle once, including after a concurrent create.                                                   | Duplicate IDs can tie stored positions and make the order unstable. | `omit-order-distinct` admits duplicate IDs at the store boundary.                                                      |
| `WholeSnapshot`        | A template captures its source at save time, and a copy uses all of the captured lines. Store replays also check fresh item IDs. | Edited, missing or reordered lines appear in a copy.                | `live-source-copy` reads the current source instead of the template. `truncate-save` drops the first line when saving. |
| `ReservedTemplate`     | A deleted template remains reserved when a delayed create arrives.                                                               | A deleted template reappears.                                       | `revive-template` admits a fresh save over the tombstone.                                                              |
| `SameAttempt`          | Retrying sends the same ID, destination and content after a selection or read change.                                            | A retry duplicates a write or sends a draft to another list.        | `allocate-retry` assigns a new ID.                                                                                     |
| `KeepDraft`            | Draft text stays with its owning list until that owner’s add settles or the user discards it.                                    | Switching lists loses unsaved text.                                 | `drop-draft` clears text when switching away.                                                                          |
| `ShownToggle`          | A delivered click uses the item and version that the view supplied.                                                              | A stale click toggles a newer item state or revision.               | `use-latest` substitutes the updated version.                                                                          |

## Run it

From the repository root, use the two test directories or run one model
directly.

```sh
pnpm test --run apps/server/test/lists apps/web/test/lists
pnpm exec everystate -json -config .agents/skills/verify-shared-lists/Order.cfg \
  .agents/skills/verify-shared-lists/SharedListOrder.tla
```

Set `TEST_DATABASE_URL` to add PostgreSQL. Each PostgreSQL test creates
and releases its own schema. The overlap fixture holds a real outer write
transaction open, starts its contender and verifies that the contender
waits for the holder in `pg_blocking_pids`. On SQLite the single write
connection gates the contender. Each exhaustive test has a 120-second
timeout. Every baseline and every mutant with only its failed invariant
removed exhausts with an empty queue.

| Config    | Distinct states | Local search time |
| --------- | --------------: | ----------------: |
| Items     |             327 |             33 ms |
| Batches   |           2,913 |             38 ms |
| Aisles    |             139 |              5 ms |
| Order     |             176 |              5 ms |
| Templates |              76 |              4 ms |
| Drafts    |          34,104 |            329 ms |

The store traces record flat rows, item versions, outcomes, receipts and
publications from real SQL. The web trace records the mounted panel’s
actual typed HTTP requests and asserts the visible drafts through list
switches. Each trace is accepted and checked again with one observation
corrupted. The mismatch must point to that line.

## Read a counterexample

In a temporary copy of `Items.cfg`, set `Broken = "stale-item"`. Add
milk and let both phones read it at version 1. One checks milk. Deliver
the other phone’s earlier edit after that check. It sends its earlier
unchecked value with the new text. The faulty transition accepts that
write with version 1, replacing the check. The store replay holds the
first committed check open so that even a second copy of the check has
to pass admission after the first.

For `omit-order-distinct`, start with positions `a=0, b=1`, read the
catalog and submit `[b,b]`. The trace accepts a catalog that has two
entries but omits `a`. The SQL counterexample sets `b` to position zero
for the first entry and skips the second update because the old position
of `b` was already one. That ties the positions of `a` and `b`.

## Real bug or modeling error?

Compare the raw path, ID, expected revisions, result and publication count
with the first divergent observation. Map version tokens by identity in the
order they are observed. Compare both grouped and flat reads after the
same writes have quiesced. A failing concurrent replay should show which
transaction held the row and whether the second transaction had actually
reached its wait. For a lost response, trace request start, server commit,
client timeout, current read and retry separately. A reproduced issue
gets a replay that fails on the old implementation.

## Bounds and assumptions

- `Items` has one existing list, one item ID, two phones, two payloads
  and at most two item revision changes. To bound a mutant retry or revival
  loop, further add attempts stop after six publications. It models
  conditional checks, edits and item deletion with the same item revision.
  List renames and list creation retries are exercised in the SQL replays.
- `Batches` has two distinct two-line receipts and one request with a
  conflicting second item ID. It has an active match shared across batches,
  an edit, a check, a removal and a changed replay. It models creation
  order in its rows. The HTTP and store tests also exercise checked-first
  grouping rules, same-batch duplicate text, skipped-only batches and
  the different meanings of single-insert and batch receipts. The store
  replays cover a reviewed add taking the list lock in both deletion orders.
- `Aisles` has one item and one removable aisle, a separate list name,
  item and assignment revision, and both omitted and stale catalog
  revisions. A later placement can lose its revision when an aisle is
  removed. `Order` has two initial aisles, one append, two reviewers
  and at most three catalog changes. Other aisle mutations and ordering
  after removal share the list lock and are exercised by the replays.
- `Templates` has one two-line source, a source edit and removal, one
  template, one copy, and late exact and changed requests. A removed
  source is abstracted as no source lines. Empty live sources and copies
  larger than one normal batch are covered by the SQL and HTTP tests.
  Template metadata and content are immutable within a saved ID.
- `Drafts` uses two lists, two draft strings, one outstanding create or
  batch attempt, two displayed versions and a single toggle payload.
  `Lose` represents an uncertain transport result. A refresh can occur
  before or after it. The model allows the user to return to the original
  list to retry an add. The web tests cover same-item IDs across lists,
  aisle movement while pending, delayed delivery of a click, and the
  real eight-second timeout. Overlapping UI writes of different kinds
  use separate components and are exercised individually, without a
  joint search. Component state lives for the current page visit.
- The store models linearize list writes at the list lock and use atomic
  transactions. Real contention, statement semantics and rollback are
  tested against both drivers. Delivery, read retry and reconnect are
  assumed from [verify-household-changes](../verify-household-changes/SKILL.md).

## Not covered

- Weekly dinner receipt and revalidation logic, beyond sharing the
  list lock in `ListStore.addReviewedItems`.
- Process crash between commit and publication, client retry across
  reloads, fingerprint collisions, and arbitrary SQL writes.
- A general SQL isolation proof, all lock queue orders across three or
  more concurrent transactions, worker runtime differences, and
  cross-process or replica lag. The model explores two-writer orderings.
  Separate read requests can observe separate commits.
- Unicode normalization, API size limits, keyboard or screen-reader
  interaction, and wall layout. The direct API and browser suites have
  additional coverage for these surfaces.

## Fixes found by the model

The store accepted `[b,b]` for a two-aisle catalog because length and
membership checks both passed. The replay failed on SQLite and PostgreSQL
before the fix. The store now checks that the submitted IDs are distinct
before changing any positions. HTTP already rejects repeated IDs during
schema decoding. The endpoint contract and app behavior are the same.

### Audit findings and owner decisions

- List writes and source snapshots share the list row lock. Initial
  template saves insert their template row before locking the source.
  Replay saves lock the existing template and return its stored
  snapshot without locking the source. Copies reserve the destination ID
  and then lock the template. A copy into an existing ID takes the
  collision path without subsequently taking an existing template lock.
  If the template insert is still uncommitted, a copy’s template lookup
  at PostgreSQL’s default READ COMMITTED isolation cannot see it. A copy
  that loses to deletion rolls back the new destination, which can be
  used by a subsequent request. Templates have no rename or replace
  operation under the same ID. The two deletion races are replayed in
  both orders.
- PostgreSQL’s `INSERT ON CONFLICT DO NOTHING RETURNING` waits for a
  concurrent insert of the same list ID. A committed winner leads to
  a new-statement replay read. A rolled back conflicting insert lets the
  waiting insert succeed. A same-ID aisle create first waits for the list
  lock, so the insert and replay read see the committed state. The same-ID
  commit paths are replayed. A failed first copy also demonstrates that
  rollback releases a provisionally reserved list ID.
- `replayList` compares the original name and template provenance. It
  returns the current name and revision after a rename. A deleted ID
  remains reserved and returns conflict for creation or copy replay.
- Aisle deletion updates every affected assignment to unassigned with
  a new assignment version. Item deletion removes its assignment. List
  deletion requires zero active items, purges item tombstones, assignments,
  batch receipts and aisles, and leaves the list tombstone. Grouped joins
  scope by list ID and join active lists and items.
- Item positions remain unique, can have gaps among visible rows and
  append beyond tombstones. Both single and batch adds take the list lock.
  Aisle removal can leave a gap. A valid reorder sets positions to the
  reviewed sequence when the order changes, and a concurrent aisle create
  either appends afterward or invalidates the reviewed catalog.
- Editing text and checking use one item revision because the wire
  sends both fields. After one wins, a stale full payload gets a conflict.
  Users who want both changes can reload and reapply the still-intended
  action. Automatically merging text and checked state would need a
  separate operation or field-level revisions.
- The flat, grouped and template-detail reads each issue one statement.
  The HTTP handlers call a single store method. Writes that read again
  after locking or after inserting hold their locks through that read
  and commit. On the web, a placement recovery GET is a later observation
  used to check whether the expected state is already visible.
- List create, paste, aisle create and template save/copy retry by
  original key and payload. Template-delete retry uses the original
  version and accepts a missing template as the intended outcome. A
  list rename with an uncertain response retains its name draft and
  uses a fresh review before overwriting a changed revision. Aisle
  rename, move and delete use the grouped recovery read and conditional
  versions. Toggle pending state is keyed by list and item. It survives
  switching or moving between groups, and clears after the command and
  its bounded refetch wait. The next click uses the rendered version.
- An eight-second browser timeout does not determine if the server
  committed. Exact retry is safe even if the original write commits
  afterward. Discard and closing a dialog or page release browser
  draft state without undoing or cancelling a possible server commit.
  Starting another write with a new key can duplicate the user’s intent.
  The owner can keep current in-memory recovery, add a reminder before
  leaving the page, or persist pending attempts across visits.

### Fault injection

Each row was tested with one temporary shipped-code edit, followed by
restoration. SQL rows failed the named replay on both engines. The three
client rows failed the mounted web test.

| Property               | Injected fault                                                                                      | Detected by                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `CurrentVersion`       | Bypassed the item revision guard.                                                                   | Second phone check succeeded.                                                              |
| `ReservedItem`         | Hard-deleted the item instead of tombstoning it.                                                    | A late add succeeded.                                                                      |
| `ReservedList`         | Physically deleted the list row.                                                                    | A late list creation with the same ID succeeded.                                           |
| `EmptyDeletion`        | Ignored active items when deleting a list.                                                          | The delete after a successful add succeeded.                                               |
| `OncePublished`        | Published on a single-item replay.                                                                  | The replay increased the publication count.                                                |
| `OriginalReceipt`      | Returned an empty batch receipt.                                                                    | The late retry lost both result IDs.                                                       |
| `AtomicOrder`          | Committed the prefix on the second entry’s ID conflict. Reversed batch iteration in a separate run. | The collision succeeded with a prefix. The reversed run returned new IDs in reverse order. |
| `SkipActive`           | Started with no existing active texts.                                                              | The second batch added another milk.                                                       |
| `CompletePlacement`    | Skipped clearing an aisle’s assignments.                                                            | The old placement revision still admitted the contender.                                   |
| `IndependentRevisions` | Revised item data when assigning an aisle.                                                          | The previously reviewed check failed.                                                      |
| `ReviewedDeletion`     | Skipped the catalog deletion guard.                                                                 | An unreviewed empty-list delete succeeded.                                                 |
| `ReservedAisle`        | Physically deleted the aisle row.                                                                   | A late aisle creation with the same ID succeeded.                                          |
| `ExactAisleOrder`      | Removed the store’s new uniqueness check.                                                           | The duplicate order succeeded on both engines.                                             |
| `WholeSnapshot`        | Copied only the first template position.                                                            | The copy lost its second item.                                                             |
| `ReservedTemplate`     | Physically deleted the template row.                                                                | The late template save succeeded.                                                          |
| `SameAttempt`          | Regenerated request and item IDs on paste retry.                                                    | The recorded requests differed.                                                            |
| `KeepDraft`            | Cleared draft text when an add timed out.                                                           | Returning to the owner list showed an empty draft.                                         |
| `ShownToggle`          | Substituted the latest queried item during a delayed click.                                         | The request no longer used the displayed revision and escaped the stale conflict.          |

## Coverage record

| Actions and boundary                                                      | Code                                                                                                      |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `Read`, `Check`, `Add`, `DeleteItem`, `DeleteList`                        | `ListStore` item and list writes, conditional admission and transactional notifications.                  |
| `Send`, `Replay`, `RemoveFirst`, `EditFirst`, `CheckFirst`                | `commitBatch`, item updates and removals. The transactional overlap replay also calls `addReviewedItems`. |
| `CreateAisle`, `Place`, `RemoveAisle`, `AppendAisle`, `Reorder`           | Aisle catalog, placement revisions, tombstones and grouped projection.                                    |
| `Save`, `Copy`, `DeleteTemplate`, `DeleteCopy`                            | Template locks, snapshots, idempotency and list ID reservation.                                           |
| `Send`, `Lose`, `Retry`, `Switch`, `Finish`, `Refresh`, `Render`, `Click` | Web list, aisle and template drafts, queries, commands and item control.                                  |
| Direct contract and persistence                                           | `packages/domain/src/lists.ts`, list API handlers and migrations, and existing HTTP tests.                |
| Trace projection                                                          | `lists.conform.test.ts` and `lists.conform.play.test.ts`.                                                 |

The fingerprint covers paths and normalized contents. The covered file list
lives in `apps/server/test/lists/lists-spec.ts`. Review the behavior and
update its models and replays before recording a new fingerprint.

**Covered fingerprint:** `sha256:afb7e1d789074d7b4759b843f4a8cc4bf0dd27e04490c61578ef30688be9edf8`
