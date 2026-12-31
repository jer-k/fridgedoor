---
name: verify-household-changes
description: Model-check and replay how committed household and calendar writes reach an open screen. Use for the household SSE stream, reconnects, post-commit notifications, or query invalidation.
---

# Verify household changes

A committed write publishes an invalidation on one of two process-local buses.
The SSE stream sends `ready` after subscribing to both. An open screen
invalidates its reads after `ready` or `changed`. The browser reconnects
after a clean close or 45 seconds without response headers or body bytes.
The server sends keepalive comments at 15-second intervals. A watched household
read retries five seconds after a transient failure, including when the stream
has stayed connected. The query retains its last good value while it retries.

The TLA+ model is checked with the workspace pin of [everystate](https://github.com/mattzcarey/everystate), 0.4.13.

## What is verified

| Property                | Rule                                                                                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TypeOK`                | The database, transport, subscriptions, buffers, timers and read stay in their modeled ranges.                                                                          |
| `ReadyAfterSubscribed`  | Both server buses are listening when `ready` is emitted. The initial refetch covers commits before subscription.                                                        |
| `NoSignalBeforeCommit`  | A notification can refer only to a visible committed revision. A rollback discards its registered callback.                                                             |
| `CoalescingKeepsLatest` | A version published on a subscribed bus stays covered by pending or delivered work, including late-subscriber replay.                                                   |
| `BackoffBounded`        | Backoff uses 1, 2, 4, 8, 16 and 30 seconds, with a reset after a stable connection.                                                                                     |
| `OneConnection`         | Another subscriber to the shared layer uses its open request and replay slot.                                                                                           |
| `SilentLinkDetected`    | A silent header wait or open body reaches request teardown and the `disconnected` broadcast.                                                                            |
| `EventuallyFresh`       | After writes stop, given stable reachability and eventual success if reads keep running, screens display the last committed revision and recover their connected state. |

- `Delivery.cfg` permits two commits with either source, rollbacks, overlapping reads, a late subscriber and failed refetches on a healthy connection.
- `Reconnect.cfg` permits one commit, one clean close before an outage, stalled headers or a silent body, repeated retries while down, recovery, and a late subscriber. A stranded attempt remains silent when future requests become reachable.
- `BodyDelivery.cfg` allows two commits and the same outage and recovery with one subscriber. It covers a write delivered before silence and another recovered by the next connection's `ready`.

## Run it

From the repo root:

```sh
pnpm verify:model household-changes
```

Set `TEST_DATABASE_URL` to a test Postgres instance to run the server replay
against an isolated schema there as well as SQLite.

- The model tests exhaust each config with an empty queue and check each
  property against a targeted mutation. The two missing timeouts also
  independently break freshness.
- The client replays drive the real typed SSE client and `HouseholdConnection`
  over `HttpClient.make` and `TestClock`. They check request abort, comments,
  reconnect timing, sharing, replay and slow subscribers. The countdown
  replay watches the real `ListCountdowns` Query and sends real SSE frames.
- The server replay uses the migrated database, real household and calendar
  buses and real SQL transactions. It writes to both stores after `ready`,
  verifies that rollback is quiet even with a nested calendar transaction,
  and reads the committed state when each signal arrives.
- The header conform run records the request, silence, abort, disconnection,
  recovery, and reconnect headers and `ready`. Replacing the final `ready`
  with `changed` fails in this run without writes.
- The body conform run watches the real `ListCountdowns` Query. Its fake
  server commits revision 1 and sends `changed`. The Query displays 1.
  The server commits revision 2 during body silence. The test observes
  the abort before `disconnected`, then recovery, the reconnect's `ready`,
  a failed refetch that retains revision 1, and revision 2 displayed after the
  five-second retry. The checker rejects a stale value at the final
  render and rejects `disconnected` at the abort position while the
  response body is still open.
- Everystate matches whole state variables. The model exposes the displayed
  revision, subscriber's offline flag, and request phase as individual
  variables. The trace records those values from Query results, received
  events, and transport callbacks. Up to three hidden steps allow for
  internal work such as subscribing both buses and forwarding SSE. This
  permits unlogged steps, so the ordering corruption also carries the
  observed open-body state at the point of the premature event.

For a counterexample with its actions and states:

```sh
pnpm exec everystate -json -config .agents/skills/verify-household-changes/Reconnect.cfg \
  .agents/skills/verify-household-changes/HouseholdChanges.tla
```

Use a copy of the config with the relevant `Legacy` value to reproduce a
deliberate break. Exit status 12 means a safety violation and 13 means a
liveness violation.

For browser E2E tests that advance an awake page with `clock.runFor`,
opt in to `keepHouseholdChangesAlive` before navigation when the test
requires a healthy feed. The helper adds SSE comments in page time while
forwarding real server events. To simulate sleep, leave the feed unmodified
and let the reconnect backoff elapse on wake.

## Read a counterexample

In the header-wait case, `BeginAttempt` starts the HTTP request,
`NetworkGoesSilent` strands it before `Headers`, and `NetworkRecovers`
makes future requests possible. Without a header deadline, the existing
request never exits and the shared stream never retries.

In the body case, the client receives headers and can receive `ready`,
then stops receiving all bytes. Without the raw-body deadline it waits for
another decoded event forever, even though the server can accept another
request. If a write commits in that interval, the read stays old. Counting
the whole silent interval as evidence of stability would also allow an
unhealthy connection to reset its accumulated backoff.

## Real bug or modeling error?

Check the timeout replay with the transport held before headers or with an
open response body that stops yielding bytes. Inspect the transport's abort
signal, the subscriber's `disconnected` event and the next request time.
The original client fails the header and body assertions at the deadline.
The raw-body deadline counts keepalive comments and the abort precedes
`disconnected`. On a body timeout, backoff stability uses the time of the
last observed bytes.

For delivery counterexamples, check when the real SQL transaction becomes
readable, then probe which bus subscribed and which shared event the
subscriber consumed. For an in-flight read, hold the real fetch and
observe its interruption and the replacement fetch. Query's
`invalidateEntry` calls `replaceFetch`, the replacement waits for cleanup,
and `onFetchExit` disregards a result from a superseded fetch.

The countdown replay fails a read on a healthy stream, observes the previous
success, and recovers five seconds later without another signal. Further
keepalives produce no reads after success. A separate list replay verifies
that a missing ID waits for invalidation and that unwatching cancels a
transient retry. The `noReadRetry` mutation leaves a final failed read idle,
which violates `EventuallyFresh` when the displayed revision is stale.

A slow subscriber can miss `disconnected` when a later `ready` or
`changed` replaces it. A subscriber that saw the loss receives a later
signal in order. Lists clears its flag on either later signal, Rewards
Progress refreshes and has no persistent disconnected flag, and Private
Photo Access rechecks its lease. The replay holds a subscriber across a
disconnect and reconnect and tests subscribers joining on either side.

## Does a change touch the verified code?

Review changes to the paths in the coverage record, the typed
`changesEndpoint` adapter in `apps/web/src/api/services/api.ts`, Effect or
everystate upgrades, and affected consumer handlers. The fingerprint flags
edits to the six focused source files. The calendar SQL file is deliberately
outside the fingerprint. The database replay pins its subscription ordering
and post-commit behavior directly.

Review covered diffs from the commit that last recorded the fingerprint:

```sh
skill=.agents/skills/verify-household-changes/SKILL.md
record=$(git show "HEAD:$skill" | rg '^\*\*Covered fingerprint:\*\* `sha256:[0-9a-f]{64}`$')
reviewed=$(git log -1 --format=%H -S "$record" -- "$skill")
[ -n "$reviewed" ] && git diff "$reviewed" -- \
  apps/web/src/household-changes/services/household-changes.ts \
  apps/web/src/countdowns/queries/list-countdowns.ts apps/web/src/api/queries/retry-failed-read.ts \
  apps/server/src/changes/{household-changes,api}.ts packages/domain/src/changes.ts
```

## Update the model for an intended change

1. Map the changed code to its action and keep independently scheduled steps separate.
2. Run the checker and replay any counterexample on the real services.
3. Update the observation projection if a boundary changes.
4. Confirm that the deliberate breaks still fail their targeted properties.
5. Review the coverage record and update the fingerprint.

## Bounds and assumptions

- **Writes and reads.** One transaction at a time, each with one source.
  The finite bound represents writes stopping. Revisions are ghost values,
  since SSE carries no revision. A read samples committed state when it
  starts. Invalidation drops the pending generation and queues another, with
  finite interrupted cleanup. The query is watched continuously. The model treats all read failures as
  transient. The replay separately checks a permanent failure and unwatching.
- **Buffers.** Each server bus has one sliding slot. The model coalesces
  server merge, transport delivery and client publication into a forwarding
  action and models the latest useful event of each shared chunk. Revisions
  on signals are lower bounds on what a subsequent read can see. A later
  signal covers all earlier visible commits even if it comes from the other
  bus. On disconnect any unconsumed signal can be replaced. The next
  `ready` covers those writes.
- **Requests and consumers.** One shared layer with a continuously subscribed
  screen and an optional second subscriber that joins once and can receive
  replay. Lists represents the connected flag. Some consumers do additional
  work on loss independently of the modeled refetch. Each request is either
  waiting for headers or reading the body. A fault strands an attempt until
  teardown, and recovery makes new attempts work.
- **Time.** Deadlines and backoff expiry are steps without wall-clock
  counters. Two delivered keepalive intervals stand for 30 seconds of proven
  activity. The replay checks exact timer boundaries and distinguishes
  a silent timeout from a clean close. `badReset` records an early reset
  for the deliberate backoff mutation.
- **Weak fairness.** `Publish` is an already-committed SQL callback.
  `BeginAttempt`, `Headers`, `BackoffElapsed`, and `SilenceDeadline`
  describe transport or timer work that runs when continuously enabled.
  `SubscribeHousehold`, `SubscribeCalendar`, `SendReady`, and
  `ForwardChange` describe the server and client continuing to pull a
  healthy stream. `Deliver` and `DeliverLate` describe live subscribers
  continuing to consume scheduled work. `StartRead` and the disjunction of
  successful and failed `FinishRead` describe fetchers starting and settling
  after finite cleanup. `RetryRead` represents the watched entry’s five-second
  interval expiring after a failed attempt. There is no fairness for writes, network recovery,
  late joins, keepalive timing, or read success specifically.
- **Liveness environment.** `EventuallyFresh` assumes that new connections
  become and remain reachable (`<>[]Available`). If a successful completion
  is enabled infinitely often, one eventually occurs
  (`SF_vars(FinishRead(FALSE))`). This allows a failed read to be the final
  outcome of a finite series of attempts, so the spec needs a retry to make
  progress. Intentional quiescence and suspended execution are abstracted as
  stuttering, so the configs disable deadlock checking.

## Not covered

- Multiple browser tabs or layers, a full unsubscribe/re-subscribe lifecycle
  in TLA+, cross-process writes, process crashes between commit and callback,
  or database replica lag. The client replay checks abort on unsubscribe.
- Browser suspension and timer throttling, misconfigured buffering proxies,
  invalid SSE content, bytes that trickle without a valid event, and
  keepalive jitter. Healthy connections assume the 15-second comments reach
  the client within the silence window. Deterministic replays inject
  comments and silence at the raw response body boundary.
- Concurrent transactions, query optimistic patches, visibility-triggered
  refresh and polling, and recovery of individual features such as private
  photo authorization. The model checks the ordered signals those features
  receive.

## Coverage record

| Actions                                                                 | Code                                                                                                                                          |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `BeginWrite`, `Commit`, `Rollback`, `Publish`                           | Effect SQL transactions and `afterCommit`, server `HouseholdChanges.notify`, and `CalendarStore.notifyChange`.                                |
| `SubscribeHousehold`, `SubscribeCalendar`, `SendReady`                  | Server `HouseholdChanges.changes` subscribes before merge; `CalendarStore.changes` subscribes before ready; `ChangesHandlers` serves it.      |
| `ForwardChange`, `KeepAlive`                                            | ChangesHandlers and the domain `StreamSse` contract, Effect's SSE decoding, and the client's `watchBody`.                                     |
| `Init`, `BeginAttempt`, `Headers`, `BackoffElapsed`                     | Web `HouseholdConnection.layer`, the typed endpoint and the stream's retry loop.                                                              |
| `CleanClose`, `SilenceDeadline`, `NetworkGoesSilent`, `NetworkRecovers` | HTTP request scope, response-header timeout, raw body watchdog and the surrounding reconnect path.                                            |
| `JoinLate`, `DeliverLate`, `Deliver`                                    | `Stream.share` sliding capacity and replay, `HouseholdChanges` filter, and raw consumers in Lists, Rewards Progress and Private Photo Access. |
| `StartRead`, `FinishRead`                                               | Effect UI Query cache's `startFetch`, `replaceFetch` and `onFetchExit`, exercised with `ListCountdowns`.                                      |
| `RetryRead`                                                             | Effect UI Query’s watched `refetchInterval` and `retryFailedRead` in the web queries.                                                         |
| Trace projection                                                        | `householdChangesTrace` in `apps/web/test/household-changes/services/household-changes-trace.ts`.                                             |

The file list lives in `apps/web/test/household-changes/services/household-changes-spec.ts`.
After reviewing the covered behavior, record the SHA-256 printed by the
fingerprint test, then run the tests again. It covers paths and contents
and survives squash merges and rebases.

**Covered fingerprint:** `sha256:de5de97ddb266d9bd4f274a821be4fc9c9264de27674d825cf7b2e03ee5598bd`
