---
name: verify-reminders
description: Model-check reminder actions, eligibility, occurrence identity, and inbox retries. Use when changing reminder settings, projection, snoozes, dismissals, or the display scope of reminder UI.
---

# Verify reminders

Reminder writes are conditional on the settings revision and the last action
on that display and reminder. An operation ID addresses a durable receipt.
The inbox projects current calendar, travel and chore data together with
those actions. During quiet hours, an otherwise actionable item may pass by its enabled type or its event series. Read and action admission share the same check. See the [reminders contract](../../../docs/reminders.md).

## What is verified

| Property            | What it checks                                                                                                                 | Harm if it breaks                                                                  | `Broken` switch                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `SingleWinner`      | A new action requires the checked predecessor version.                                                                         | Two tabs can both change the same reminder version.                                | `skip-version` bypasses the predecessor check.                                                                      |
| `OriginalReceipt`   | Exact redelivery returns the original receipt. An amended accepted operation ID conflicts.                                     | A lost response can extend the snooze or make a successful action appear rejected. | `discard-receipt` rejects a replay. `accept-amended` accepts an amended replay.                                     |
| `CurrentReview`     | A fresh action uses the settings revision checked by the service.                                                              | A queued tap can change a reminder reviewed under discarded settings.              | `skip-revision` accepts the stale revision.                                                                         |
| `ClockAtAdmission`  | A fresh snooze uses the clock after entering the write lock.                                                                   | A display can show the reminder again too early.                                   | `pre-lock-clock` computes the deadline from the earlier service check.                                              |
| `SettingsRevision`  | One conditional settings write wins. An identical retry returns the current save. SQL replays exercise null options.           | A competing first save can replace the display's selected options.                 | `overwrite-settings` admits a stale conflicting write.                                                              |
| `AtomicPublication` | Each commit publishes once. Rejected and replayed deliveries leave stored actions and publication counts alone.                | Displays miss updates or refresh for an action that never committed.               | `notify-retry` publishes on the first exact or amended redelivery.                                                  |
| `DismissalLifetime` | A dismissal persists and stays hidden for the same occurrence and scheduled time across edits, time and settings changes.      | A reminder returns after dismissal.                                                | `clear-dismissal` deletes actions when settings turn off. `show-dismissed` ignores a saved dismissal in projection. |
| `DisplayIsolation`  | An action only changes the acting display's projection.                                                                        | Dismissing on one screen hides the reminder on another.                            | `share-dismissal` copies the dismissal to the other display.                                                        |
| `SnoozeWindow`      | A still-eligible snoozed item returns at the stored deadline with its saved version.                                           | The reminder reappears early or cannot be acted on again.                          | `early-return` ignores the deadline in projection.                                                                  |
| `VisibleItems`      | Reads include due, unfinished items and exclude disabled, quiet, future, expired, cancelled and completed candidates.          | A due reminder is lost or appears at the wrong time.                               | `drop-chore` loses an eligible chore. `ignore-quiet` leaks a reminder into quiet hours.                             |
| `StableIdentity`    | Title changes preserve identity. Scheduled starts, travel revisions, task cycles and task incarnations distinguish identities. | A title edit resurrects a dismissed item or an old dismissal covers a new task.    | `title-identity` incorporates the title. `ignore-incarnation` conflates task lifetimes.                             |
| `DistinctIdentity`  | Different reminder kinds and source identities have separate keys.                                                             | An action for a departure hides the event too.                                     | `merge-kinds` gives the first departure and event the same key.                                                     |
| `InboxRetry`        | The retried request uses the original display, item, version, action and operation ID. Changing display remounts the inbox.    | A lost response can cause a new write or change another display.                   | `new-retry-id` allocates an ID on retry. `reuse-other-display` retains the retry after rebinding.                   |
| `InboxExclusion`    | A pending or unconfirmed action blocks another new action.                                                                     | A second tap writes while the first result is unknown.                             | `allow-overlap` bypasses the input guard.                                                                           |
| `InboxPause`        | Dim and screensaver preserve a same-display retry, including one whose row changed during a poll.                              | A display wakes with the action's result still unknown and no retry.               | `forget-on-pause` drops the unconfirmed attempt.                                                                    |

`Exceptions.cfg` checks both admission paths with independent type and series
flags. A series exception applies to an upcoming event or a departure. The
model assumes source and disposition checks already ran.

| Property            | `Broken`            | Injected fault in the shipped service                            |
| ------------------- | ------------------- | ---------------------------------------------------------------- |
| `ReadType`          | `read-type`         | Ignore the display’s type allowance only on reads.               |
| `ReadEvent`         | `read-event`        | Ignore the event flags only on reads.                            |
| `ActType`           | `act-type`          | Ignore type allowances only when checking fresh actions.         |
| `ActEvent`          | `act-event`         | Ignore event flags only when checking fresh actions.             |
| `QuietGate`         | `allow-quiet`       | Skip quiet-hour filtering on ordinary reads and action checks.   |
| `DisabledGate`      | `allow-disabled`    | Project departures even when Time to leave is disabled.          |
| `AwakeGate`         | `suppress-awake`    | Apply allowance filtering to ordinary reads outside quiet hours. |
| `TypeNeedsSchedule` | `allow-unscheduled` | Keep applying saved type allowances when quiet hours are off.    |

Each temporary source change failed **preserves old settings and uses both
quiet exceptions for reads and actions** on SQLite and PostgreSQL. This
HTTP replay covers migration defaults, both allowances, disabled types,
blocked and accepted actions, stable departure identity and toggling the
quiet-hours schedule off and back on.

`ReminderActions` separates the tab capture, the service's eligibility
check and admission under the settings lock. `Actions` explores two
tabs acting on the same predecessor and a settings change while a write
waits. `Receipts` lets a fresh action replace the snooze and lets the
original operation replay after that change and expiry.
`ReminderEligibility` uses `Visibility` for two displays, time changes
and saved dispositions, and `Sources` for simultaneous kinds and a
checked chore delivered after a source change. `ReminderInbox` models
the mounted session, polling, unknown responses, pause and display
rebinding independently of server admission.

## Run it

From the repo root:

```sh
pnpm test --run apps/server/test/reminders apps/web/test/reminders
pnpm exec everystate -json -config .agents/skills/verify-reminders/Actions.cfg \
  .agents/skills/verify-reminders/ReminderActions.tla
```

Set `TEST_DATABASE_URL` to add isolated PostgreSQL schemas. SQLite uses
a real in-memory connection with a serialized writer. PostgreSQL replays
hold a real transaction open and inspect `pg_blocking_pids` before
releasing the holder. Each model and mutant run uses a 120-second test
timeout. A baseline search and every search with only the broken
invariant removed must exhaust with an empty queue.

| Config     | Distinct states | Native seconds |
| ---------- | --------------: | -------------: |
| Actions    |           1,852 |          0.053 |
| Receipts   |             608 |          0.040 |
| Visibility |          20,480 |          0.166 |
| Sources    |          10,560 |          0.155 |
| Inbox      |           1,040 |          0.035 |
| Exceptions |             193 |          <0.01 |

The SQL conformance trace records actual settings revisions, action
versions, receipts and publication counts. The browser trace records
the real typed client's request path, zone and payload. Both accept the
real run and reject a corrupted receipt or wire request at its altered line.

## Read a counterexample

Set `Broken = "pre-lock-clock"` in a temporary copy of `Actions.cfg`.
Enable reminders, capture and check a snooze, advance the clock and
deliver the checked request. The deadline is two model ticks after
the check, even though admission happened later. The replay holds the
settings lock across a one-minute clock advance and requires the saved
deadline to be ten minutes after release.

Set `Broken = "reuse-other-display"` in `Inbox.cfg`. Click, lose the
response, rebind to display 2 and retry. The original request still
describes display 1. In the app, the shell's display key prevents that
attempt from surviving the rebind.

## Real bug or modeling error?

Compare the displayed reminder ID and version, the effective settings
revision at the service check and under the settings lock, and the
resulting receipt and action row. Compare instants after parsing them.
For a source race, record the task incarnation, occurrence key,
scheduled instant and travel revision. For a browser race, compare the
path and body of each POST, including the display ID and zone.

A mismatched abstract key can indicate a broken normalization. Check
the raw IDs and the first divergent trace line before changing the model.
A reproduced implementation bug needs a replay that fails on the old
code and a model switch for the relevant behavior.

## Bounds and assumptions

- The action configs use one display's current reminder, two request IDs
  and two settings writes. `Actions` allocates both IDs to competing tabs.
  `Receipts` reserves one for an action against a later observed version.
  One run therefore never contains both a third contender and a later
  successful action. A delivery can be lost, redelivered late or amended
  after acceptance. Clock ticks and snooze duration are scaled to fit
  expiry, quiet entry and deadline in a few steps.
- The settings abstraction uses disabled, enabled and enabled with quiet
  hours. It omits independent lead, departure and chore option edits.
  The store replays check null lead time and quiet hours and reject
  a competing first write with different options. A settings retry can
  replay the current save, including the no-op at its current revision.
  Older settings saves have no retained receipt.
- `Visibility` holds up to two scheduled starts and two independent
  displays. One action per identity and display suffices to check retention
  and suppression. A second action through a returned snooze belongs to
  `Receipts`. `Sources` uses two travel revisions, cycle dates and task
  lifetimes with one captured chore action, including completion followed
  by undo or replacement while the action waits. It abstracts one
  occurrence per reminder kind and distinguishes canonical identity
  inputs. The model treats identical canonical inputs as the same key.
- The inbox uses two item IDs, versions, actions and display IDs, with at most
  two fresh requests. A pause changes activity without remounting. A
  display or time-zone rebind changes the owning instance. The household
  delivery, retry and reconnect guarantees come from
  [verify-household-changes](../verify-household-changes/SKILL.md).
- PostgreSQL's settings row lock covers both settings and action writes
  for a configured display. The state row is read under that lock.
  SQLite serializes at the connection and transaction level. A missing
  settings row means disabled. First writers contend on the settings
  primary key, and action receipts require the settings row to exist.

## Not covered

- The schedules model checks eligibility at a read. It does not guarantee
  the browser gets a successful read within an item's lifetime. It uses
  discrete time and models quiet as a gate. SQL tests exercise real
  timestamps, local-midnight behavior, DST gaps and folds, and clock rewinds.
- The model abstracts database failures, crashes after commit and before
  publication, pruning, connection pool behavior and IANA rule updates.
  The existing HTTP replay exercises restart and expiry. SQL replays run
  against the Node drivers. Cloudflare uses the same store with a
  serialized Durable Object SQLite driver.
- The inbox model omits explicit Refresh, which can discard an uncertain
  attempt after a successful read, and page reload, which discards the
  component model. Exact receipt replay remains a server guarantee.

## Fixes found by the model

An action used the service's wall time before it waited for the settings
row lock. A pending one-minute wait could leave nine minutes of snooze.
The store now samples its clock after the lock and revision checks. Both
database replays advance the clock while the write is waiting and fail
with the old code.

### Audit findings and owner decisions

- Pairing associates a name and proof with an existing Display ID. It
  does not exchange IDs. A different ID reaching the shell mounts a
  new reminder center even in the same device zone. The center's own
  time-zone key controls its inbox. The shell replay verifies that a held
  request cannot be sent to a new ID.
- The action checks the candidate before its write transaction. In the gap
  an event can start, quiet hours can begin, a chore can be completed or
  undone, a source can move or the household zone can change. A same-display
  settings write or competing reminder action invalidates the conditional
  write. A source or clock change can still leave a receipt for the
  previously checked identity. The receipt has no effect on a changed
  identity. If the same occurrence comes back by undo or by restoring the
  scheduled time, its dismissal still applies. The chore race replay
  exercises completion before the write, undo afterward and a replacement
  with the same task ID. Decide whether undo should create a fresh
  reminder or whether admission must lock and reproject source data.
- Overdue dated one-offs and open completion cycles retain their scheduled
  day and stay due across midnight. An evening repeat becomes missed at
  household midnight. A new occurrence waits until its own threshold.
  Undated one-offs use the current day for their threshold and retain
  the same dismissal. Departure lookup can find a departure for tomorrow's
  event. Event lead is an absolute window on each read. It does not depend
  on the last poll. Quiet can cover the entire lifetime of an event or
  departure. Decide whether skipped windows need a summary or reminder
  history.
- Quiet hours use display wall time. A DST fold can re-enter a quiet
  range, and both occurrences of the same minute get the same quiet
  decision. A time in a gap is skipped. Household defaults use 9 a.m.,
  noon and 6 p.m. in the schedule zone. Explicit household-local times
  use Temporal's compatible disambiguation, advancing gaps and choosing
  the earlier instant in a fold. A wall clock rewind behind a snooze
  deadline can hide a returned reminder again. Decide whether wall
  clock corrections merit a persisted monotonic policy.
- A due item waits for the next successful active read, normally the
  next 20-second poll. Going active after a dim or screensaver pause
  reads promptly. Items that expire during the pause or between reads are
  absent. The component replay verifies both the polling gap and wake.
- Whole-second UTC fields use a fixed representation. Snooze deadlines
  can carry milliseconds, so string order would get some comparisons
  wrong, including a whole second just before its fractional deadline.
  The server parses deadlines and sorts by instant with reminder ID as
  the tie breaker. Travel projection also sorts by instant.

### Fault injection

Each row was run against the temporarily modified shipped source. The
targeted tests excluded the fingerprint test. Every SQL fault failed on
SQLite and PostgreSQL. Every browser fault failed in the mounted app or
inbox replay. The production source was restored between runs.

| Property          | Temporary shipped fault                                                           | Replay or conformance failure                                                                  |
| ----------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| SingleWinner      | Skipped the predecessor check.                                                    | The queued dismiss posted after a snooze with the same predecessor.                            |
| OriginalReceipt   | Rejected saved operations. Separately removed argument comparison for the action. | The late receipt diverged. The amended action returned the old receipt.                        |
| CurrentReview     | Ignored the checked settings revision.                                            | The queued action posted after settings were turned off and on.                                |
| ClockAtAdmission  | Restored the original pre-lock clock sample.                                      | The saved deadline was 09:10:00.127Z instead of 09:11:00.127Z.                                 |
| SettingsRevision  | Let the conflicting first insert update the row.                                  | The held first writer and its contender both saved.                                            |
| AtomicPublication | Published when returning a saved receipt.                                         | SQL conformance rejected the publication count on the retry line.                              |
| DismissalLifetime | Deleted actions on a settings update.                                             | The old dismissal disappeared after re-enabling settings.                                      |
| DisplayIsolation  | Read action state without the display filter.                                     | Display 2 lost its reminder after display 1 dismissed it.                                      |
| SnoozeWindow      | Compared the deadline as text.                                                    | The reminder returned at the whole second before the fractional deadline.                      |
| VisibleItems      | Removed the quiet gate.                                                           | The departure appeared during quiet hours.                                                     |
| StableIdentity    | Added the title to the key. Separately omitted task incarnation.                  | A rename resurrected the event. The replacement chore inherited the old dismissal.             |
| DistinctIdentity  | Encoded the departure as the event's identity.                                    | The event and the revised departure both disappeared behind the original dismissal.            |
| InboxRetry        | Allocated a new retry UUID. Separately removed the shell's display key.           | Browser conformance diverged on retry line 7. The held retry leaked into the new display's UI. |
| InboxExclusion    | Removed the pending and uncertain click guards.                                   | A second POST went out during the first action.                                                |
| InboxPause        | Cleared the attempt when pausing.                                                 | The Retry action button was gone on wake.                                                      |

## Coverage record

The fingerprint covers the reminder domain schema, HTTP handlers, migrations,
projection and store, the calendar and task inputs, travel revision, household
zone, app shell, reminder UI and query code. Re-run the model, replays and
conformance before updating it. The wall suite also covers the browser wake path.

**Covered fingerprint:** `sha256:2035ebdeab21121dde1b4ca7a1fb411d1c1026c6aa11082e7763a585dcad48ad`
