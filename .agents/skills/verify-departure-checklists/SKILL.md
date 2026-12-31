---
name: verify-departure-checklists
description: Model-check departure links, canonical chore completion, database write ordering, and editor retries. Use when changing the preparation API, its dependencies, or the web checklist.
---

# Verify departure checklists

A checklist links existing personal chore slots to one departure. Use the
[API contract](../../../docs/departure-preparation.md) when reviewing the models.

| Config     | Property                 | Check                                                                                                     | Broken switch         |
| ---------- | ------------------------ | --------------------------------------------------------------------------------------------------------- | --------------------- |
| Links      | `UniqueSlot`             | Two events cannot own the same live slot.                                                                 | `duplicate`           |
| Links      | `ReviewedRevisions`      | A new link or unlink uses the reviewed checklist, event and travel.                                       | `ignore-revision`     |
| Links      | `ExactLinkReceipt`       | Only the last exact request returns its receipt. Late requests cannot revive an unlink.                   | `accept-changed`      |
| Links      | `BeforeLeaveBy`          | Fresh links close at leave-by. Unlink and exact retry stay available.                                     | `use-old-clock`       |
| Lifecycle  | `Invalidated`            | Event, travel, chore and member revisions invalidate existing links, including after a value is restored. | `follow-edit`         |
| Lifecycle  | `Preserved`              | Position-only reorders and unchanged snapshots preserve live links.                                       | `drop-preserved`      |
| Lifecycle  | `ChoreSurvives`          | Calendar and event deletion remove the associations and leave the chores.                                 | `delete-chore`        |
| Lifecycle  | `ReviewedReplacement`    | A replacement or undo with an outdated checklist review cannot remove a concurrent addition.              | `ignore-review`       |
| Completion | `CanonicalStatus`        | Tasks and the checklist agree on slot status.                                                             | `separate-status`     |
| Completion | `SlotVersion`            | Each real transition advances the slot version, including undo.                                           | `keep-version`        |
| Completion | `CurrentObservation`     | A stale observation conflicts even after status returns to the observed value.                            | `ignore-slot-version` |
| Completion | `ExactCompletionReceipt` | The last exact action can replay, even after leave-by. A changed or displaced action conflicts.           | `replay-changed`      |
| Completion | `OncePublished`          | A state change publishes once. An exact retry, unguarded no-op or rejection publishes zero times.         | `publish-noop`        |
| Locks      | `NoLockCycle`            | The two modeled writers can acquire their next lock or finish.                                            | `checklist-first`     |
| Locks      | `ClockAfterLocks`        | A fresh link or completion waiting across leave-by is rejected.                                           | `early-clock`         |
| Web        | `SameAttempt`            | Uncertainty preserves the original request and operation ID through refresh.                              | `new-attempt`         |
| Web        | `FreshReview`            | Changed revisions need a new review before sending a fresh request.                                       | `skip-review`         |
| Web        | `MatchingRow`            | The checklist projection accepts only matching departure revisions.                                       | `match-by-id`         |

## Run it

```sh
pnpm verify:model departure-checklists
pnpm exec everystate -json -config .agents/skills/verify-departure-checklists/Links.cfg \
  .agents/skills/verify-departure-checklists/DepartureLinks.tla
```

Set `TEST_DATABASE_URL` to include PostgreSQL. Each PostgreSQL test uses an
isolated schema. The overlapping store replays hold a real write transaction
open and confirm a PostgreSQL lock wait through `pg_blocking_pids`. The
SQLite client queues the second writer on its single connection.

| Config     | Generated | Distinct | Queue | Local check |
| ---------- | --------: | -------: | ----: | ----------: |
| Links      |    11,979 |       52 |     0 |      253 ms |
| Lifecycle  |    24,888 |    5,992 |     0 |      116 ms |
| Completion |     1,577 |      102 |     0 |       19 ms |
| Locks      |     9,835 |    4,312 |     0 |      162 ms |
| Web        |       589 |       78 |     0 |       21 ms |

Each broken config violates exactly its named invariant. Removing that
invariant exhausts the search with the other invariants still enabled.
For example, let both phones read an eligible slot for different events.
Commit the first link and try the second phone's reviewed request. With
`duplicate`, both checklists own the slot. In SQL, the second link waits
for the task row and checks the active-links query after the first commits.

The completion trace observes SQL-backed Tasks and checklist status, slot
versions, response receipts and publication counts. A mounted completion
dialog traces its actual typed HTTP request, a failed reply, a changed
checklist and retry. The tests corrupt the stale server response at line 5
and the retry operation ID at line 6 and require the model to report the
first mismatch at that line.

## Bounds and audit findings

- Links has one slot, two events and three checklist revisions per event.
  Lifecycle represents an edit or restore by rotating its opaque revision.
  It starts with a link and permits one other-device addition. Physical
  deletion and immutable event and member identities are exercised in SQL.
- Completion has one slot, two operation IDs and three slot
  transitions. The model counts unguarded Tasks writes and checklist
  writes. Direct API tests also cover recognition, guarded Tasks
  operations and invalidated link receipts.
- The lock model uses two writers and exclusive resources. The event lock
  protects travel and checklist revision reads. New links lock task and
  member before eligibility, and completion takes the reward mutex before
  entering its event/task/member sequence. Task removal and member removal
  can cascade to links. A Postgres probe checks that a link writer waiting
  on a task has not locked existing checklist links. The model abstracts
  row shapes, lock modes and foreign-key internals. It does not prove
  freedom from deadlocks involving multiple rows, three or more writers, or
  third-party SQL. In particular, deleting a calendar and a chore can each
  cascade to several shared link rows through different parent keys. The
  replay does not force opposite row orders for those cascades.
- Exact link retry checks the active link with a single MVCC read while
  holding the event lock. A concurrent chore or member edit can commit
  after that read, so the returned receipt can describe a link that has
  already disappeared by the time the client renders it. The read is a
  valid point in the overlap. Requiring retries to wait for related edits
  would change that contract.
- Link and completion receipts retain the most recent operation only.
  Replaying after another operation requires a fresh read and decision.
  Undo of an event move restores event data without reviving old links.
  The household can add links again after reviewing current choices. A slot
  still linked to a departed event stays reserved until it is unlinked or its
  revisions change. Automatically releasing it at leave-by would change
  which chores can be linked to the next departure.
- Web uses one retained attempt and two abstract revisions. The typed
  HTTP test compares the full path and body. Pending attempts live in the
  mounted component. Recovery after navigation, reload, or a process crash
  would need separate persistence and is an owner decision.
- Database commit and notification delivery are separate. Multiple changes
  can coalesce in the live stream. Cross-process delivery, real provider
  networking, and wall layout are outside this suite.

## Fixes found by the model

Repeating an ordinary Tasks check-off, or undoing an already pending slot,
published an extra `changed` event even though the mutation changed
neither the slot nor its revision. A lost response and retry, or two
devices tapping the same chore, could cause other devices to refresh
again. The Tasks store now publishes only when it changes the slot or
records a new guarded operation. The SQL replay asserts the slot and
publication count on both databases.

## Fault injection

Each temporary shipped-code change failed its named test with the
fingerprint test excluded. Store and API tests failed on both engines,
except for the early clock mutation and lock probe, which failed on
PostgreSQL. The web faults failed in the named UI or projection test.

| Property                 | Injected fault                                         | Test                                 |
| ------------------------ | ------------------------------------------------------ | ------------------------------------ |
| `UniqueSlot`             | Skip the active-link check.                            | Competing links                      |
| `ReviewedRevisions`      | Ignore the event and travel preconditions.             | Concurrent travel edit               |
| `ExactLinkReceipt`       | Replay a changed link request.                         | Competing links and last receipt     |
| `BeforeLeaveBy`          | Move leave-by one second later.                        | Task lock reaches cutoff             |
| `Invalidated`            | Ignore the member revision when reading live links.    | Member rename and restore            |
| `Preserved`              | Skip the position-only link revision update.           | Board reorder API                    |
| `ChoreSurvives`          | Delete linked tasks during calendar cleanup.           | Calendar removal                     |
| `ReviewedReplacement`    | Skip the reviewed checklist against event replacement. | Replacement and undo API             |
| `CanonicalStatus`        | Always project the checklist as pending.               | Canonical task race                  |
| `SlotVersion`            | Skip tracking actual slot transitions.                 | Canonical task race                  |
| `CurrentObservation`     | Admit a mismatched observed slot version.              | Canonical task race and undo         |
| `ExactCompletionReceipt` | Ignore changed payload fields for the same ID.         | Server trace                         |
| `OncePublished`          | Publish unchanged unguarded Tasks writes.              | Canonical task race and server trace |
| `NoLockCycle`            | Lock existing checklist links before the task.         | PostgreSQL lock probe                |
| `ClockAfterLocks`        | Sample the cutoff before locking the task and member.  | Task lock reaches cutoff             |
| `SameAttempt`            | Allocate a new operation ID on retry.                  | Mounted completion dialog            |
| `FreshReview`            | Allow a queued submit using a stale draft revision.    | Editor story                         |
| `MatchingRow`            | Ignore the travel revision in the projection.          | Today departure matching             |

Covered paths and normalized contents are hashed in
`apps/server/test/departure-preparation/departure-spec.ts`. Review changes
to these paths and update the models and replays before refreshing the hash.

A rejected Preview snapshot removal exits before calendar cleanup. No departure link, chore or version changes.

The preparation chooser uses the reviewed slot and member versions. The editor
replay distinguishes an option removed during refresh from an explicit clear.
An uncertain retry still sends the same change against the same revisions.

Today embeds Agenda and shares its member renderer. Departure matching,
checklist revisions and the completion command are unchanged.

Skipped chores keep a disabled checkbox when other chores can change.
They still have no completion selection. Unlink uses the same reviewed revisions.

**Covered fingerprint:** `sha256:3f59604f68cd3deaddf3a9dfb040043f19a3065d27d5f404a0f1361d0ab6639c`
