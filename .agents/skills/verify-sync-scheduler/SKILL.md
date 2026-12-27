---
name: verify-sync-scheduler
description: Model-check and replay calendar polling across Node dispatch ticks and Cloudflare Durable Object alarms. Use when changing SyncScheduler, the runtime sync drivers, source poll and schedule queries, or rescheduling after a calendar subscription edit.
---

# Verify calendar feed scheduling

ICS, Google and CalDAV use one scheduler per household runtime.

- **Reserve a calendar once.** The shared polling set limits Node to two
  calendars and Cloudflare to one, including fibers waiting for a calendar
  lock. The window bounds memory use and outbound connections. Every
  scheduled fetch takes the same per-calendar lock as a manual refresh and
  a single-calendar edit.
- **Admit the oldest captured attempt first.** Each dispatch with room reads a
  bounded prefix from every source before reserving any polls. Each read
  accounts for the starting vacancies, currently reserved IDs and that source's
  retry entries. Merge the captured due attempts by the later of the stored
  attempt and retry deadline, then by calendar ID. Admit up to the starting
  number of vacancies.
- **Recheck before fetching.** A source re-reads the subscription under the lock.
  It skips a missing, disabled or postponed subscription, even if a dispatch had
  already reserved it.
- **Respect the retry deadline.** Source syncs persist their next attempt.
  A failure that escapes a poll adds a separate one-minute delay in memory.
  Dispatch checks that delay again when admitting a calendar from a captured list.
- **Recalculate the alarm.** Cloudflare programs the earliest effective
  attempt, floored to one second in the future if it is already due.
  A typed schedule error contributes a one-minute retry for that source.
  A defect that aborts `nextDue` schedules a one-minute retry for the alarm
  itself. An alarm step always requests another calculation, including when
  the step defects. The gate holds across the query and storage write.

This folder holds a TLA+ model, exhaustive checks through
[everystate](https://github.com/mattzcarey/everystate) 0.4.13, and replays
against the real scheduler, source recheck and drivers.

## What is verified

| Property              | In one sentence                                                                                                                                       | Harm if it breaks                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `OnePollPerCalendar`  | A reservation and its calendar lock prevent concurrent scheduled fetches of the same ID.                                                              | Two fetches can race to publish the same feed.                             |
| `BoundedConcurrency`  | The scheduled poll reservations, including active fetches and waiting fibers, stay within capacity.                                                   | A backlog can overload the server and feed hosts.                          |
| `RechecksDue`         | A fetch only starts when the subscription still exists and its stored attempt is due at the dispatch cutoff.                                          | A removed or postponed subscription can still be fetched.                  |
| `OldestEligibleFirst` | Each reservation selects the earliest eligible captured attempt by effective deadline and calendar ID.                                                | Newer attempts can overtake an overdue calendar.                           |
| `HonorsRetry`         | A captured candidate cannot start while its live failure retry is still in the future.                                                                | Repeated writes or network requests can start immediately after a failure. |
| `AlarmCovered`        | Once outstanding recalculations settle, pending work has an alarm within the earliest effective deadline or the applicable floor or failure fallback. | A wall display can stop receiving updates.                                 |
| `QueryFailureWakes`   | A failed alarm schedule query leaves a wake-up within the fallback period, even if it could not report any calendars.                                 | A temporary query failure can permanently stop alarm-driven polling.       |
| `EventuallyPolled`    | Every due calendar is eventually fetched or removed, with weak fairness for runtime and poll progress.                                                | A subscribed calendar can stay stale indefinitely.                         |
| `TypeOK`              | Every variable stays within its declared domain.                                                                                                      | The model can silently stop describing valid scheduler state.              |

### Configurations

- `Node.cfg` and `Cloudflare.cfg` start with three due calendars. Node has a
  window of two and Cloudflare has a window of one. Every config checks all
  safety properties and `EventuallyPolled` on its full graph.
- `CloudflareIdle.cfg` starts empty, either before startup rescheduling or
  with an alarm already due, and permits one new subscription.
- `CloudflareQuery.cfg`, `CloudflareDefect.cfg` and `CloudflareStep.cfg`
  have one calendar per source. Each injects at most one fault, respectively
  a typed schedule failure, a defect in the gated `nextDue`, and a defect
  in the alarm step. Each checks safety and liveness together.

## Run it

From the repo root:

```sh
pnpm vitest --run apps/server/test/feeds/{sync-scheduler-model,sync-scheduler.play,ics-subscriptions}.test.ts
```

- `sync-scheduler-model.test.ts` checks every config, the coverage
  fingerprint, and the able-to-fail mutations. Every named property has
  a mutation that breaks it.
- `sync-scheduler.play.test.ts` uses the real drivers and scheduler,
  fake sources and alarm storage, and Effect's `TestClock`. Replays cover
  shared IDs, both runtime windows, oldest effective deadline and ID
  ordering, schedule-window expansion, stale and shifted retries,
  progress under saturation, step and query failures, and concurrent
  recalculation.
- `ics-subscriptions.test.ts` drives the real ICS source through removal
  and postponement after the schedule read but before the queued poll
  acquires the lock.
- `sync-scheduler-trace.ts` converts snapshots of the fake table, fetch
  starts and exits, both dispatch schedule reads, the actual alarm storage,
  and a measured retry deadline from `nextDue`. The recorded run must conform to
  `CloudflareIdle.cfg`. Replacing the retry alarm with a deletion must
  produce a mismatch at that write. The eight hidden steps allowed
  between checkpoints account for unobserved candidate admission, release
  and alarm gate operations.

To check the saturated Cloudflare configuration directly, run the following.

```sh
pnpm exec everystate -config .agents/skills/verify-sync-scheduler/Cloudflare.cfg \
  .agents/skills/verify-sync-scheduler/SyncScheduler.tla
```

Add `-json` for machine-readable output. Exit status 12 means a safety
violation and 13 means a liveness violation. The tests require
liveness counterexamples in both saturated configurations under `Legacy = "source"`.
The `Legacy = "order"` mutation reverses the merged priority and must violate
`OldestEligibleFirst`.

## Read a counterexample

Read the actions in order and check what changed after each step. The
pre-fix `HonorsRetry` counterexample reads as follows:

1. `ReadSchedule` captures a due calendar whose old poll is still active.
2. `FinishPoll` records its failed poll's retry and `ReleasePoll` clears
   the shared reservation.
3. `Admit` uses the older snapshot and reserves the calendar again.
4. `StartPoll` starts the next fetch before the retry deadline.

The replay suspends the Node dispatch during its second source read and
lets the first poll fail and release its reservation before the scan
resumes. Admission reads the live retry deadline before inserting into
`polling`.

A liveness counterexample returns to an earlier state. Follow the loop
and look for the due calendar that never appears in `active`. The
Node replay uses a first source that can refill both slots every second.
The Cloudflare replay holds the alarm until the first source's retry is due.
The first source stays eligible in both replays, and the merged order gives
the second source a turn.

## Real bug or modeling error?

- **It reproduces and contradicts the documented behavior.** Keep the
  replay, fix the implementation, and rerun the unchanged property.
- **It reproduces and the documentation leaves the behavior open.** Keep
  the property and an expected-failure replay. Record the open question.
- **It does not reproduce.** Find the missing code guard or operation
  boundary. For example, allowing abstract dispatches to loop without
  time advancing produced a spurious Node starvation trace. The model
  now includes the spaced timer between dispatches.
- **Conformance reports a mismatch.** Read the failed observation and
  nearest model states. Check both the action and the captured state
  against the code. A mismatch can also identify a projection error,
  such as supplying only one field of the retry map where everystate
  expects the full map.

Never weaken a property, add fairness, or narrow `Next` just to make a
check pass.

## Does a change touch the verified code?

Review the coverage record for changes to candidate reads, calendar
locks and reservation lifetimes, retry bookkeeping, the Node timer,
alarm delivery and recalculation, subscription rechecks and committed
edits. Also review changes to these tests or the everystate pin.

The fingerprint test prints the current value whenever a covered file
changes. To find changes since the last review:

```sh
skill=.agents/skills/verify-sync-scheduler/SKILL.md
record=$(rg '^\*\*Covered fingerprint:' "$skill")
reviewed=$(git log -1 --format=%H -S "$record" -- "$skill")
[ -n "$reviewed" ] && git diff "$reviewed" -- apps/server/src/feeds \
  apps/server/src/node/sync-driver.ts apps/server/src/cloudflare/{sync-driver,worker}.ts \
  apps/server/src/calendars/service.ts
```

If the diff reaches an operation in the coverage record, update the
model and tests before recording a new fingerprint.

## Update the model for an intended change

1. Change the action for the code that changed. Keep separate operations
   where another fiber can interleave.
2. If a scheduling rule changes, agree on the new rule and update its
   sentence and property together.
3. Run the checks and replay any new counterexample against the real code.
4. Extend `sync-scheduler.play.test.ts` and its trace conversion for new
   observable behavior.
5. Break the changed guard in a model mutation and confirm that a check
   fails. Revert any scratch changes to production code.
6. Review the coverage record before replacing the fingerprint.

## Bounds and assumptions

- Three IDs across two sources, a runtime window of two on Node and one
  on Cloudflare, at most one committed subscription edit, and at most one
  injected schedule or step fault. The sparse fault configs use two of the
  three IDs.
- Time is relative. Zero means due now, one represents a later successful
  attempt or the floor on an overdue alarm, two is a fresh retry delay,
  and three means absent for stored attempts and alarms. On each tick
  the model ranks the distinct due and overdue attempt and retry deadlines
  together as negative values. Older deadlines get smaller ranks and equal
  deadlines stay equal. No retry has a separate sentinel below every rank.
  Alarm readiness uses zero for any due deadline. The Node timer
  becomes ready after a scan and can tick while earlier polls are active.
  Cloudflare delivery may occur after an alarm becomes due.
- A source's due recheck and fetch start share the calendar lock. A
  single-calendar edit can commit after the captured schedule read
  and before that recheck. `FinishPoll` accounts for the resulting
  attempt or retry state, and `ReleasePoll` frees the shared slot.
- Weak fairness represents an advancing clock, delivery of an enabled
  timer or alarm, and completion of the source scan, admitted polls
  and storage operations. It gives no priority to a calendar waiting
  for a reservation. The typed and defective schedules recover after
  the injected fault.
- An alarm snapshot may become stale while its writer holds the gate.
  Its storage write can briefly delete the alarm or program a later
  value after an edit commits. The edit's queued recalculation queries
  again under the same gate and supersedes that write. The guarantee
  applies once the alarm step and queued recalculations settle.
- The `Legacy` mutations model a naive duplicate admission without
  the shared reservation or lock, a missing cap, stale row or retry
  checks, a truncated schedule window, out-of-order alarm writers,
  a skipped alarm finalizer, dropped query fallbacks, a skipped
  second source, source-ordered admission, reversed merged priority, and
  an out-of-range retry for `TypeOK`.

## Not covered

- Completion-driven refills and an alarm time budget are follow-ups. Node
  waits for its next dispatch tick. A slow feed delays the next Cloudflare
  alarm because the driver awaits the poll before requesting rescheduling.
- Exact backoff arithmetic, jitter, `Retry-After`, the date ceiling, and
  clock changes during a dispatch scan. TestClock replays cover the
  one-minute unexpected-failure delay and one-second overdue alarm floor.
- The locked-recheck model uses relative time at fetch start. A reservation
  that waits across clock ticks retains the dispatch cutoff in the real source.
- Multiple app processes or Durable Object instances, restarts, storage
  write rejection, scheduler shutdown and interruption, repeated or
  permanent schedule failures, and an unexpected Node schedule defect.
- Account-wide disconnect, manual refresh ordering, network timeouts
  and adapter behavior. The shared-ID replay covers duplicate source
  nominations with fake sources. The model assigns a single source to
  each calendar as in the supported subscription data.
- SQL contents and feed adapter behavior beyond the actual ICS recheck
  replay. The model abstracts the housekeeping that removes expired
  retry entries. Those entries no longer delay an attempt.

## Coverage record

| Model action                   | Code                                                                                                                                                                                                                                                                                                 |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Init`                         | `makeScheduler` initializes lock, polling and retry state. `makeHousehold` waits for the API to register sources and calls `scheduler.reschedule`. The idle config also represents an already-due alarm with no current subscriptions.                                                               |
| `Wake`, `Tick`                 | Node's forked `dispatch` repeated with `Schedule.spaced("1 second")`. Cloudflare invokes `Household.alarm` and `runAlarm` when its programmed alarm is delivered.                                                                                                                                    |
| `ReadSchedule`, `SkipSchedule` | `pollDue` reads each source with the starting vacancies plus the live reservation count. Its wrapper adds the source's retry count to the limit, then projects the maximum of stored and retry timestamps. A typed error returns `null` and the scan moves on. Source SQL sorts by timestamp and ID. |
| `StepDefect`                   | A defect escapes the schedule read in `runStep`. `runAlarm` catches it and executes the finalizer.                                                                                                                                                                                                   |
| `Admit`, `AdvanceScan`         | After collecting due candidates from every source, `pollDue` sorts by effective timestamp and ID, checks the live retry and shared reservation, and forks the poll. It stops at the starting vacancy budget or the live cap.                                                                         |
| `StartPoll`                    | `withPermit(id)` runs the registered ICS, Google or CalDAV `poll` under the shared lock. Each looks up the row and checks enablement and its timestamp against the cutoff.                                                                                                                           |
| `FinishPoll`                   | Each source's sync persists its next attempt; the registered poll wrapper clears the retry or records `syncScheduleRetryMillis` for an unexpected failure.                                                                                                                                           |
| `ReleasePoll`                  | The forked poll's `Effect.ensuring` removes its ID from `polling`.                                                                                                                                                                                                                                   |
| `Edit`                         | Each source save, Google publication and the calendar service's delete commit under `withPermit` and call `reschedule` after commit.                                                                                                                                                                 |
| `CompleteStep`                 | `runStep` joins its polls and reads `nextDue`; the return value is discarded by the driver. `runAlarm` requests recalculation in `Effect.ensuring`.                                                                                                                                                  |
| `TakeGate`, `ReadAlarm`        | `alarmDriver` acquires its semaphore before `nextDue` reads each source and combines the effective attempts or query fallback. A defect aborts those reads and the driver supplies the fallback.                                                                                                     |
| `WriteAlarm`                   | `alarmDriver` calls storage `setAlarm` with the overdue floor, or `deleteAlarm`, then releases the gate.                                                                                                                                                                                             |
| `WriteOvertaken`               | Mutation only. Represents a stale storage call winning after an edit's write if the alarm driver's gate is bypassed.                                                                                                                                                                                 |
| Trace conversion               | `schedulerTrace` reads captured fake storage, schedule and poll state and projects time to the model's relative deadlines and overdue ranks. Records the individual source reads before polling.                                                                                                     |

Files covered are `apps/server/src/feeds/sync-scheduler.ts`,
`apps/server/src/node/sync-driver.ts`, `apps/server/src/cloudflare/sync-driver.ts`,
`apps/server/src/cloudflare/worker.ts`, `apps/server/src/calendars/service.ts`,
`apps/server/src/feeds/ics-subscriptions.ts`, `apps/server/src/feeds/google-calendars.ts`
and `apps/server/src/feeds/caldav-calendars.ts`.

To record a new fingerprint:

1. Confirm that each action still covers the current code.
2. Run the command and confirm that only the fingerprint test fails.
3. Replace the recorded value with the one printed by the test. Keep
   exactly one fingerprint line.
4. Run the command again and confirm that everything passes.

The fingerprint is a SHA-256 over each covered path and its contents,
computed by `coverageFingerprint` in `sync-scheduler-spec.ts`.

The main and PR demo snapshot has no subscription row. It never enters the scheduling set. The service rejects changes to that copy before edits or rescheduling.

**Covered fingerprint:** `sha256:2c66aeedd1b17515bf0e7a8a7637fc2fcd1d021ce31aca6bee8ff5f16aecaeae`
