---
name: verify-display-pairing
description: Model-check display pairing, reviewed link changes, attempt limits, and browser proof recovery. Use when changing pairing endpoints, link transactions, or the display pairing panel.
---

# Verify display pairing

A pending challenge binds a code and browser proof to one display ID. Approval
consumes the challenge and creates a separate link identity. A name and
preference edit commits against the reviewed link and preference versions.
See the [pairing contract](../../../docs/display-pairing.md).

## What is verified

| Property                     | What it checks                                                                                                                                      | Harm if it breaks                                                          | `Broken` switch                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `IssuedOnce`                 | An approval consumes the current code on the display that was issued it.                                                                            | A rotated or already used code can authorize a link.                       | `ignore-code` accepts a code that is no longer current.                                          |
| `LiveAtAdmission`            | Approval checks current time after obtaining the pending row lock.                                                                                  | A code can be accepted after expiring in the lock queue.                   | `pre-lock-clock` uses the earlier time.                                                          |
| `ProofIsolation`             | Browser operations check the proof. Foreign status returns unlinked.                                                                                | Another browser can act against or identify the pending or linked display. | `wrong-proof` permits foreign rotation. `read-wrong-proof` permits foreign status.               |
| `PrivateChallenge`           | Only a successful start or rotation returns a code to its requester.                                                                                | An unrelated browser receives a code in a rejected start.                  | `leak-challenge` discloses a pending challenge.                                                  |
| `ActiveLink`                 | A first start cannot replace an active link.                                                                                                        | Another start silently revokes an administrator's approved display.        | `overwrite-link` replaces an active link.                                                        |
| `CurrentReview`              | Edits and administrator unlinks require the reviewed identity and revision.                                                                         | An older draft can change a replacement link or remove a newer revision.   | `stale-review` admits a stale review.                                                            |
| `AtomicPreferences`          | A conflicting preferences write leaves name and revision unchanged.                                                                                 | A rejected Save changes some of the values.                                | `partial-edit` persists the name and revision on conflict.                                       |
| `PreservedPreferences`       | Removing a link preserves preferences.                                                                                                              | Revoking management resets the display.                                    | `erase-prefs` clears preferences on unlink.                                                      |
| `Publication`                | A committed preference write publishes once. Rejections and link-only writes publish zero.                                                          | Displays miss a settings change or refresh for a rejected write.           | `publish-rejection` publishes on rejection.                                                      |
| `PresenceIdentity`           | A separate presence write affects only the identity returned by the status read.                                                                    | An old browser appears to have contacted the replacement link.             | `touch-display` writes presence by display ID.                                                   |
| `AttemptBudget`              | A window admits up to 16 starts and 10 approvals.                                                                                                   | An exhausted window admits an extra attempt.                               | `extra-attempt` admits an eleventh approval.                                                     |
| `FailedGuessCounts`          | An ordinary miss consumes an approval attempt.                                                                                                      | A rejected guess leaves the budget untouched.                              | `rollback-miss` rolls back the miss.                                                             |
| `PendingCapacity`            | Competing starts cannot take more than 32 pending slots.                                                                                            | Both writers claim the last slot.                                          | `stale-capacity` uses the old capacity check at insertion.                                       |
| `StartOwnership`             | A second start inside the lease is blocked. A superseded start can neither issue a fallback nor display a code or change the newer proof.           | A stale tab takes over pairing after another tab has claimed it.           | `ignore-lease` allows a start during the lease. `stale-start` accepts a superseded start result. |
| `LeaseRelease`               | A failed fallback status or a fiber interruption releases the owned lease.                                                                          | A finished request delays an immediate retry.                              | `strand-lease` retains the lease on those exits.                                                 |
| `FreshReply`                 | A stale reply cannot publish a result or replace or clear the newer proof.                                                                          | A stale reply displays a different link or discards the current proof.     | `stale-reply` applies results from an older generation.                                          |
| `UncertainProof`             | An unlinked status during an uncertain start preserves its proof.                                                                                   | A request that commits late leaves its browser unable to rotate the code.  | `drop-uncertain` deletes the proof.                                                              |
| `CheckedCode`                | A successful but expired delayed start response cannot display its code.                                                                            | The wall displays a code that expired before the response arrived.         | `show-stale-code` displays it.                                                                   |
| `StatusResynchronizesExpiry` | A successful pending poll sets the local expiry from the current server duration minus time spent waiting. Later poll failures preserve that timer. | The wall displays an expired code even after a successful poll.            | `fixed-timer` holds the initial timer. `uncorrected-status` uses the full reply duration.        |
| `CurrentCodeOnRead`          | A successful status check invalidates an older tab's code, including when expiry timestamps match.                                                  | The wall keeps advertising a replaced code after a current check.          | `expiry-only` treats equal expiry as enough to retain the code.                                  |

The real HTTP test separately checks the secret boundary. Successful starts
return the raw code only to their caller. No response includes browser tokens
or stored digests, and other endpoints, validation failures and application
logs disclose no code. This uses synthetic values and the real HTTP logger.

`Link` follows two display IDs through starting, rotating, approving, editing
and unlinking. `Expiry` separates submission, clock movement and admission.
`Presence` separates a status read from its quiet write. `Attempts` and
`Capacity` isolate the counter and pending-row limits. `Browser` explores two
tabs, uncertain responses and generations. `StatusTimer` follows a shortened
server deadline through a delayed successful poll and subsequent failures.
`View` isolates the next successful read after another tab rotates a code.

## Run it

From the repo root:

```sh
pnpm test --run apps/server/test/displays apps/web/test/display/pairing-settings.play.test.ts
pnpm exec everystate -json -config .agents/skills/verify-display-pairing/Link.cfg \
  .agents/skills/verify-display-pairing/PairingLink.tla
```

Set `TEST_DATABASE_URL` to include PostgreSQL with an isolated schema per
test. The PostgreSQL concurrency replays check for a blocked transaction
before releasing the holder. SQLite runs the same write schedules through
its serialized connection. All model and mutant tests have a 120-second
timeout. The baseline and each run with only its broken invariant removed
must exhaust with an empty queue.

| Config      | Distinct states | WASM seconds |
| ----------- | --------------: | -----------: |
| Link        |          11,159 |        0.907 |
| Expiry      |              90 |        0.005 |
| Attempts    |             374 |        0.005 |
| Capacity    |               7 |        0.004 |
| Browser     |          45,429 |        0.925 |
| StatusTimer |             134 |        0.004 |
| View        |             176 |        0.004 |
| Presence    |              14 |        0.002 |

The SQL trace observes actual preference versions, reply states and
publications through approve, lost-response retry, edit conflict and unlink.
The browser trace records the typed client's real request paths and observed
results when another tab takes over the proof. Both reject a changed
observation at its trace line.

## Read a counterexample

Use a temporary copy of `Expiry.cfg` with `Broken = "pre-lock-clock"`.
Issue the code, queue approval, move past the deadline and admit the request.
The stale sample admits the approval. The database replay holds the row
across the deadline and checks the rejected approval and empty list.

For `stale-start` in `Browser.cfg`, give the first rotation a conflict,
hold its fallback status, let the lease end and start in tab 2. A late
unlinked status lets tab 1 replace the new proof and send a fresh start.
The client replay exercises both sides of the lease boundary, checks the
request count and confirms that the new lease and proof survive tab 1's
reply. With `strand-lease`, fail the fallback status or interrupt the
request before expiry. The old lease survives and delays the next start.
With `fixed-timer` or `uncorrected-status` in `StatusTimer.cfg`, start
with a local clock behind the server deadline and deliver a delayed
successful poll. The old or unadjusted timer still displays the code when
the trusted deadline arrives.

In `View.cfg`, start in both tabs without moving time and read from the
first. With `expiry-only`, its invalid code stays visible despite the read.

## Real bug or modeling error?

Compare the submitted display, proof generation, code issuance, link
identity and both versions with the conditional writes. Compare expiry
against the wall clock sampled after the row lock. Capture the HTTP outcome
and resulting rows separately when simulating response loss. Compare
publication from the outer transaction's commit with the observed changes
in the trace. For browser mismatches, verify whether the latest reply was
actually for the same stored generation and whether the code came from a
start result or a status read. Use synthetic credentials and proof values.

## Bounds and assumptions

- `Link` uses three successive issuances over two IDs and two proof choices
  per ID, with up to two preference writes per display. A second admin is
  represented by another delivery naming an earlier link and revision.
  The model enumerates earlier reviews without storing an administrator
  identity or a network queue for both administrators. Time stays fixed in
  this config. It omits overlap between a second display's full lifecycle
  and a link held through expiry. Only `Expiry` queues approval across clock
  advancement and cleanup. It uses one display and an abstract deadline.
- Successful starts mint a fresh abstract code and every approval has a
  new abstract link ID. The model assumes distinct issued symbols and
  does not assign probabilistic guarantees to the generator or make any
  claim about never reusing an expired code's characters in a later
  issuance. The store enforces uniqueness among stored pending codes.
  Approval uses the code the administrator entered. The physical display
  check remains part of the user's workflow.
- `Attempts` has the real limits and two consecutive fixed windows with
  monotone time. `Capacity` begins at 31 pending rows and explores two
  claimants for slot 32. It omits unrelated starts and approvals on other
  rows while both claimants wait. The store replays use the real limits
  and check cleanup of expired candidates separately. Database failures
  are abstracted in the models. A replay injects a preference read failure
  after approval and checks the actual rollback.
- `Browser` uses two generations, two tabs and four time steps. It
  represents pending responses and lost results, including a stale reply
  after a successful second start or an external generation change.
  A start can outlast its lease. The model separates waiting on a
  request from whether the proof is still owned, and abstracts a
  fallback start at the point that its compare-and-swap succeeds.
  It omits longer sequences with multiple successive claimants.
  `StatusTimer` uses one issued code, a stale local timer, one successful
  poll and a later failure. `View` checks the state after the next
  successful read and allows a stale tab to continue displaying before
  that read. The browser does not model all combinations of independently
  stepped server, device and monotonic clocks. Recovery assumes the device
  can reach the server, storage works and sufficient attempt budget is
  available. Household delivery, retries and reconnects are covered by
  [verify-household-changes](../verify-household-changes/SKILL.md).
- `Presence` uses two incarnations of the same display. A replay pauses
  the SQL statement after the authorized read and then unlinks and
  re-pairs before executing the held presence write.

## Not covered

- The models omit restart mid-request, a notification transport outage,
  database connection failures and browser storage loss beyond the
  synthetic read failure and missing-proof cases in the replays.
  The SQL replays cover Node SQLite and Node PostgreSQL. The Worker
  uses the same store with its runtime SQL adapter.
- A disconnected or frozen browser can keep cached code text or link
  status until it resumes and checks. The limits on what a successful
  check can show are separate from admission and link state on the server.
- The HTTP test exercises the handler responses and the application's HTTP
  logger. It does not cover proxy, database server or browser extension
  logging.

## Fixes found by the model

- **Expiry under lock.** On PostgreSQL the attempt counter can be locked
  while approval still waits for the challenged row. Sampling before the
  row wait let an approval through after its deadline. Approval now locks
  the matching pending row, then samples time and consumes it. SQLite's
  writer is already held by the attempt reservation.
- **Lease release after failure.** A rotation conflict followed by a
  failed status read used to return its issue while leaving the browser
  lease set. The requesting fiber now cleans up the lease it owns on
  exit, including interruption, while preserving its uncertain proof.
  The replay retries immediately after the status failure and interrupts
  a fallback start with and without a newer generation already stored.
- **Late response and equal expiry.** The requesting tab subtracts
  conservative request elapsed time from the advertised lifetime and
  discards a reply whose usable time ran out before delivery. Status now
  carries the local proof generation inside the client. The panel clears
  the previous code after a successful read from a newer generation
  even when the server expiry timestamp is identical. A limited start
  in the current tab may keep the prior code when status confirms it.
- **Expiry after a successful poll.** Start and pending status responses
  both deduct the measured wall or monotonic elapsed time. A successful
  poll replaces the local timer's duration with the adjusted server
  observation. The UI replay receives a short duration after a slow read,
  then loses later reads and still hides the code at the corrected deadline.

### Audit findings and owner decisions

- `reserve` updates the attempt row inside the transaction. A conflict
  returned after commit (ordinary misses, proof conflicts or a consumed
  code) charges the attempt. Start capacity rejection also commits the
  reservation. A database failure or failing preferences read rolls the
  transaction back, including the reservation and approval. A miss skips
  the preferences read, so that failure path does not refund an ordinary
  guess. If the owner wants storage failures charged, that is a separate
  accounting contract.
- The server compares window start and expiry against its wall clock.
  Moving forward can end a window or expire a row immediately. Moving
  back up to a minute can extend a window. If the recorded start is more
  than a minute ahead of the corrected clock, the implementation resets
  that counter. An expired pending row that has not been cleaned up can
  be considered live again after a backwards correction. A forward
  correction followed by cleanup deletes the row permanently. Decide
  whether clock correction should retain current wall-clock semantics or
  use a persistent monotone policy with defined restart and multi-process
  behavior.
- A lost approval response leaves a committed link. A duplicate approval
  conflicts, and the administrator panel offers Refresh displays for both
  the unknown response and the consumed-code error. The list shows the link
  if another administrator has not removed it. A historical receipt
  would give stronger confirmation than the current list.
- Presence linearizes at the row read. A delayed status may return the
  previously linked name, but the later touch is scoped to the old link
  ID. The next status reveals the unlink or replacement. A read requiring
  stronger freshness would need a different contract.
- Two starts use the common start counter and the primary key. Cleanup
  and approval contend on the same row in PostgreSQL. A committed
  rotation or cleanup makes the old code unavailable. A committed
  approval makes the row non-pending so cleanup leaves it alone. A first
  start waiting behind an unlink can insert after unlink commits. If the
  active row is still present when start is admitted, start conflicts.
- `ExpirePairingCode` uses a local timer and a successful pending poll
  normally refreshes the server observation. A frozen tab cannot redraw
  the panel. Whether the browser's monotonic timer advances during sleep
  depends on platform and timer delivery, so the visible text can lag on
  wake until the timer or the next successful read runs. A successful
  pending poll corrects the local timer; a failed poll leaves the last
  successful deadline in place.
  Decide whether to mask the code across wake, tab activation, offline
  periods or all three until a fresh check.
- The fifteen-second start lease may elapse after a rotation conflict
  while the first tab is waiting on status or storage. In that schedule
  the second tab can claim the proof. The first tab's status read does
  not write a challenge, and its generation check blocks a fallback
  start and any proof change. In-flight server requests that commit after
  a timeout remain a separate case. The lease bounds how long an
  abandoned tab can block a new start when no cleanup can run.
- `startingUntil` and `unconfirmedUntil` remain persisted wall-clock
  deadlines. A large forward step can end either guard. A backwards
  step outside their plausibility windows can also clear either guard;
  a smaller backwards step can prolong it. A queued read shares its
  original admission time. Generation checks protect newer proof writes
  even when a clock correction admits work earlier. A rollback that
  loses the original proof can require waiting for the server-side
  challenge to expire. Device and server deadlines can disagree for this
  purpose. Decide whether a browser lock or persistent ownership protocol
  should replace the wall-clock lease under clock corrections.
- The documented unlinked-UUID reservation lasts while a foreign pending
  challenge exists. Wrong proof cannot read that code, rotate it or
  change an active link. A correct new start can succeed after expiration
  and cleanup, subject to normal capacity and budget. Pairing does not
  confer administrator or private photo access.
- A superseded rotate-conflict status cannot install a fresh proof. A
  superseded first or fallback start response cannot clear the new
  lease or display its code. A stale successful unlink cannot delete
  newer proof. A stale failed unlink reaches the status path, which
  cannot replace or clear newer proof. Ordinary pending, linked and
  unlinked status results also pass that generation check. When storage
  has already been cleared, a late unlinked result is harmless and may
  still report unlinked. Normal first and fallback start outcomes release
  their own lease during the response write, including HTTP failure or
  timeout. A failed fallback status or a fiber interruption releases it
  through the exit finalizer. A storage operation that ambiguously fails
  after attempting to write a new generation also takes that cleanup path.
  A request refused as busy never owns the lease. A superseded request
  leaves the new generation alone. If the page is terminated or storage
  remains unavailable, the persisted lease expires on its own.

### Fault injection

Each row temporarily changed shipped code. The tests ran without the
fingerprint check and the source was restored between runs.

| Property                   | Temporary shipped fault                                                                                              | Observed failure                                                                                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IssuedOnce                 | Removed the code predicate at admission.                                                                             | Approval no longer rejected the replaced code.                                                                                                                   |
| LiveAtAdmission            | Used the clock from reservation.                                                                                     | PostgreSQL admitted the code held through expiry.                                                                                                                |
| ProofIsolation             | Removed the status proof predicate.                                                                                  | Foreign status returned details.                                                                                                                                 |
| PrivateChallenge           | Returned a challenge when no row was issued.                                                                         | A rejected first start produced a challenge.                                                                                                                     |
| ActiveLink                 | Replaced an active row on first start conflict.                                                                      | The active-link rejection failed.                                                                                                                                |
| CurrentReview              | Ignored the administrator unlink revision.                                                                           | Both the edit and stale unlink succeeded.                                                                                                                        |
| AtomicPreferences          | Removed the edit transaction.                                                                                        | The conflicting edit changed the stored link.                                                                                                                    |
| PreservedPreferences       | Deleted preferences during administrator unlink.                                                                     | The retained settings assertion failed.                                                                                                                          |
| Publication                | Published a preference change during approval.                                                                       | SQL conformance diverged on publication.                                                                                                                         |
| PresenceIdentity           | Updated presence by display ID.                                                                                      | The delayed write updated the replacement's presence. The initial overlapping SQL replay missed this fault, so the replay now pauses before executing the write. |
| AttemptBudget              | Raised the approval limit to eleven.                                                                                 | Both contenders returned Conflict.                                                                                                                               |
| FailedGuessCounts          | Rolled back the transaction on a miss.                                                                               | Misses left the counter below the boundary.                                                                                                                      |
| PendingCapacity            | Accepted a thirty-third pending row.                                                                                 | The last-slot contender succeeded.                                                                                                                               |
| StartOwnership             | Disabled the busy guard. Skipped the fallback generation check. Separately ignored the final start reply generation. | The early contender sent a POST; the stale fallback issued another request; a stale successful reply returned its code.                                          |
| LeaseRelease               | Removed the exit cleanup. Separately omitted its generation guard.                                                   | The failed-status and interruption replays retained a lease, or an interrupted old request cleared the newer lease.                                              |
| FreshReply                 | Ignored the status reply generation.                                                                                 | Browser conformance diverged on the final line.                                                                                                                  |
| UncertainProof             | Deleted proof on an unlinked read.                                                                                   | Recovery no longer reused the saved proof.                                                                                                                       |
| CheckedCode                | Returned a challenge after its usable duration elapsed.                                                              | The component did not report the delayed result as changed.                                                                                                      |
| StatusResynchronizesExpiry | Held the initial timer. Separately removed elapsed-time adjustment from pending status.                              | The expired code was still visible after the successful poll and later read failure.                                                                             |
| CurrentCodeOnRead          | Compared only expiry when retaining a code.                                                                          | The replaced code remained visible after polling.                                                                                                                |
| Secret boundary            | Logged a generated synthetic code.                                                                                   | The real HTTP test caught the disclosure.                                                                                                                        |

## Coverage record

The fingerprint covers the pairing contracts, access gates, handlers,
migration, pairing and preference stores, browser client, IndexedDB proof
store and both pairing views. Rerun the models, replays, conformance and
handler checks before recording a new fingerprint.

**Covered fingerprint:** `sha256:3f4f20eaab80b145d1f7ccc6f66b7528523fdf2a7b12246857dcc647f24ce6ae`
