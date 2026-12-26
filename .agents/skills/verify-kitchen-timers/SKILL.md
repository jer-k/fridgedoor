---
name: verify-kitchen-timers
description: Model-check shared kitchen timer writes, retries, expiry, and the timer panel and wall display projections. Use when changing kitchen timers or their screensaver guard.
---

# Verify kitchen timers

The timer ID identifies one lifetime. A version identifies one committed
revision. The server decides when a write is valid and each display
estimates expiry from a read. See the [kitchen timer contract](../../../docs/kitchen-timers.md).

## What is verified

| Property                      | What it checks                                                                                                                                                  | Harm if it breaks                                                                    | `Broken` switch                                                                                                                                                |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TypeOK`                      | Store clocks, revisions, timer fields and outcomes stay in their declared domains.                                                                              | A trace can accept an impossible response or row.                                    | `response-type` emits an unknown success outcome.                                                                                                              |
| `VersionCommitsOnce`          | A captured version authorizes at most one commit, even across devices.                                                                                          | Two taps with one revision can both change the timer.                                | `reuse-version` accepts the previous revision for a different transition.                                                                                      |
| `ExactRetrySucceeds`          | A matching start or exact last transition returns the current snapshot or removal acknowledgment.                                                               | A lost response makes a successful write look rejected.                              | `lose-start-retry` or `lose-action-retry` rejects a matching retry.                                                                                            |
| `TimeConserved`               | Accrued running time and the unspent segment account for the original duration.                                                                                 | Pausing or resuming creates time or finishes a timer early.                          | `extra-time` adds to the frozen remainder.                                                                                                                     |
| `ExpiryAtCommit`              | Authorization uses the effective state after the write has waited.                                                                                              | A late cancel can remove an alert awaiting dismissal.                                | `pre-lock-clock` checks cancel against the earlier sample.                                                                                                     |
| `ExpiredRemainsVisible`       | A read still returns an expired timer awaiting dismissal.                                                                                                       | The alert disappears before anyone acknowledges it.                                  | `hide-expired` hides the expired row.                                                                                                                          |
| `RemovalIsPermanent`          | Tombstones keep revision metadata and erase the details. The ID stays retired.                                                                                  | A late request resurrects a removed timer and its details.                           | `reuse-id` accepts a start on the tombstone.                                                                                                                   |
| `PublicationIsAtomic`         | Commits publish once. Retries and rejections leave rows and publications alone.                                                                                 | Retrying extends a deadline or wakes other clients for no change.                    | `publish-rejection` publishes on the first conflict.                                                                                                           |
| `FreshDimSession`             | Without any watchers, the next mount renders only after a fresh timer sample.                                                                                   | A dismissed or cancelled timer flashes again when the wall goes dim.                 | `retain-idle-snapshot` keeps cache data across the unwatched interval.                                                                                         |
| `GuardRequiresSuccessfulRead` | The guard clears only with a successful latest completed read and zero locally finished timers.                                                                 | A slideshow hides a timer alert or starts without a usable read.                     | `clear-after-failure` clears on a failed read without finished timers.                                                                                         |
| `EveryDeadlineSampled`        | The next wake is the earliest unsampled deadline, the finished set matches sampled local time, and the clock sample never rewinds or leads the monotonic clock. | A finish is late, early, missed, or undone by a queued clock message.                | `skip-first-deadline` selects the later deadline, `clamp-early-wake` treats an early scheduler wake as the deadline, and `accept-old-sample` accepts a rewind. |
| `LatencyBound`                | The estimated deadline differs from the true deadline by at most half the read RTT under the stated clock assumptions.                                          | Network asymmetry creates a larger expiry error than the read's uncertainty permits. | `receive-anchor` uses response time in place of the midpoint.                                                                                                  |
| `ActionBindsReview`           | A new action requires online state, a settled successful read and a matching visible state and version.                                                         | A click on stale controls applies a different action than the household reviewed.    | `allow-unsettled` sends an action during a pending or failed read.                                                                                             |
| `RetryPreservesRequest`       | An unconfirmed start or action resends the same wire request.                                                                                                   | Repeating a lost start creates a second timer, or replay targets another timer.      | `change-retry` changes the request's ID.                                                                                                                       |

Two modules keep server lifecycle and client behavior independent.
`KitchenTimerStore` shares the `Lifecycle` and `Race` configs.
`KitchenTimerDisplay` has two workloads. `Projection` explores clock and
query timing. `Panel` holds the clock workload fixed while it explores
action review and write retries.

## Run it

From the repo root with the pinned tools:

```sh
pnpm vitest --run apps/server/test/kitchen-timers apps/web/test/kitchen-timers
pnpm exec everystate -json -config .agents/skills/verify-kitchen-timers/Race.cfg \
  .agents/skills/verify-kitchen-timers/KitchenTimerStore.tla
```

The suites run in `pnpm check`. Set `TEST_DATABASE_URL` to run the
server traces against both SQLite and isolated Postgres schemas.

- `kitchen-timers.test.ts` exhausts all four configs with an empty queue,
  finds a counterexample for each switch and exhausts that mutant with
  only its target invariant removed. It also checks the fingerprint.
- The store replays hold one real transaction open while a different fiber
  runs. Postgres checks `pg_stat_activity` before releasing the lock.
  SQLite queues the contender on its serialized connection. The replays
  check the SQL rows, publication counts, exact retries and expiry.
- The browser replays mount the real components and query cache over
  controlled transport and monotonic clocks. They check timer counts,
  the guard, stale action dispatch and HTTP request identity.
- The conform suites record real SQL and store responses, and query samples,
  rendered counts, guard attributes and wire actions from real components.
  Each accepts the observed run and rejects a corrupted observation on
  its altered line.

## Read a counterexample

Set `Broken = "clamp-early-wake"` in a temporary copy of `Projection.cfg`.

1. `Mount` starts a read. `Receive` establishes an estimated local deadline.
2. `WakeEarly` represents a scheduler waking before monotonic time reaches
   that deadline, as can happen when the device clock pauses during sleep.
3. The mutation promotes the sample to the deadline. The model has reported
   a finished timer even though the local monotonic clock is behind it.
   `EveryDeadlineSampled` fails.

For a store counterexample, use `pre-lock-clock` in `Race.cfg`. Start a
timer, capture a cancel while it runs, tick to the deadline and deliver the
request. The mutation checks the capture time and removes the expired timer.

## Real bug or modeling error?

Replay the counterexample using the appropriate fixture. For a store trace,
compare the captured version, wall clock at lock release, SQL row, response
and publication count. For a display trace, inspect the read's request and
response times, its server sample, the query status and the rendered count
or guard. Check whether the timer components shared a query cache.

- A reproduced violation needs a regression replay and a switch that
  represents the old behavior.
- When conform rejects a real trace, check the failing action or observation
  first. UUIDs and bounded times are projected before comparison. Preserve
  the original request during replay even if the current view has changed.
- Review the relevant code and state the new behavior before recording a
  replacement fingerprint.

## Bounds and assumptions

- `Lifecycle` uses one ID and one captured request, clocks 0–4, durations
  2–3 and up to five revisions. That fits two pause/resume cycles.
  `Race` uses two devices with separate immutable captured requests,
  clocks 0–2 and up to three revisions. Two distinct start names and
  durations stand for any change to the start payload. A device may
  overwrite its capture after rereading. Deliveries preserve a captured
  request so the next delivery can represent a lost reply or a late packet.
- A store delivery represents the serialized write after the lock. A tick
  between `Capture` and `Deliver` can occur during network transit or lock
  wait. SQL lock timing and publication deferral are replayed directly.
  The lifecycle model uses a nondecreasing server clock.
- `Projection` uses one display, two deadlines, seven time units and reads
  with zero or two units of latency. The server sample can occur at each
  integer position within the read. With request and response times
  `q` and `r` and the server sample's local equivalent `s`, estimation
  error is `(q + r) / 2 - s`. Since `q <= s <= r`, absolute error
  is at most `(r - q) / 2` while both clocks advance at the same rate.
  This bounds the estimate. Paint, scheduler latency, initial discovery
  after expiry and the panel's one-second sampling interval add delay.
- `Panel` uses one displayed row, two version tokens and finite draft
  values. Local expiry is represented by a newly observed row state.
  Retry identity includes action, ID, version, name and duration.
- The guard treats a pending refresh as the previous completed result.
  A failed read blocks even when the dim-clock label can still use the
  last good snapshot. The refresh replay also checks the five-second
  retry interval, which the model represents as a retry edge.
- Checks are safety searches at modeled update boundaries. Deadline
  progress assumes the scheduler gets to run. The early-wake action
  allows a wake without monotonic progress.

## Not covered

- Server wall-clock steps, restarts, driver failures and publication loss
  between a SQL commit and process exit. Replays document wall-clock steps
  and the HTTP tests cover restart and endpoint validation.
- Production request latency distributions, sleeping or throttled browsers
  that cannot run a scheduled task, simultaneous reads from different
  transports, and cancellation of a read whose response is already en
  route. The household changes suite covers transport and reconnect
  ordering. This suite checks the timer refresh at that boundary.
- Runs beyond the bounded IDs, revisions, clock and request slots, and
  cross-route photo and night-clock transitions. The wall idle suite
  consumes the guard and checks those transitions separately.

## Fixes found by the model

The dim-clock sampler used to treat the return of a sleep as proof that
monotonic time reached the deadline. The controlled-clock replay freezes the
monotonic clock while the scheduler wakes and fails on the old code. The
sampler now reads monotonic time and waits again if needed. A fresh read
after wake can move the estimate forward without waiting out the old sleep.

The store replays record two existing wall-clock decisions. A forward clock
step can expire a timer early in elapsed time. A backward step can revive
an expired timer and let a pause freeze more than the original duration.
Choosing portable elapsed time or sticky expiry requires deciding how to
persist and recover that information across restarts. On SQLite the start
clock sample follows acquisition of the serialized transaction. On Postgres
it precedes the INSERT, so contention that delays a _successful_ insertion
can consume its full duration. Sampling after admission would change when
a start takes effect. Same-ID INSERT contention produces only one created
row on both stores, regardless of whether the contender sends matching data.

The early-dismiss replay shows the existing conflict message, with Finished
returning to Running after a fresher read. The guard can then go from
blocked to clear and back to blocked. Options include a server-confirmation
window or delaying dismissal until the server deadline is certain. Keeping
a previous successful guard while refresh is in flight lets an active
slideshow continue through routine invalidations. Changing that policy
would also change slideshow entry and interruption behavior.

## Coverage record

| Model action or observation                     | Code                                                                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `Start`, `Get`, `Reply`                         | `KitchenTimerStore.start/get/list`, `readTimer`, endpoint response types, and the kitchen timers table.                              |
| `Capture`, `Deliver`, `Transition`              | Versioned API payloads, serialized transactions, row locks and the store's retry branch.                                             |
| `Commit`, `Tick`                                | Row updates, tombstones, frozen remainder, deadlines and `HouseholdChanges.notify` after commit.                                     |
| `Mount`, `Unmount`, `Refresh`, `FailRead`       | `ListKitchenTimers` query lifecycle, `retryFailedRead`, household invalidation and query reconnect.                                  |
| `Receive`, `Advance`, `WakeEarly`, `LateSample` | Query midpoint, `timerDisplay`, `nextDeadline`, `sampleAtDeadline` and monotonically sampled finished count.                         |
| `Render` guard and count                        | `FinishedTimers` renders both outputs. `AppShell` mounts the watchers, and `wall-idle-return` observes and rechecks the guard.       |
| `Observe`, `Click`, `Start`, `Respond`, `Retry` | `KitchenTimers` query checks, action dispatch, request allocation, conflict handling and unconfirmed write retry.                    |
| Trace projection                                | Server SQL and responses in `kitchen-timers-trace.ts`. Browser query, DOM and wire observations in `kitchen-timers.conform.test.ts`. |

The coverage files are listed in `apps/server/test/kitchen-timers/kitchen-timers-spec.ts`.
The fingerprint hashes paths and contents with LF line endings. It survives
squash merges and rebases. Review the code and suite before updating it.

**Covered fingerprint:** `sha256:36b4b4e88f3b7b470b884474f384160b0157f3355d2efa909e999ec832d0b48f`
