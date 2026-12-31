---
name: verify-wall-idle-return
description: Model-check and conform the wall display controller. Use before and after changing wall idle return, night-window sampling, the demo photo screensaver, wake handling, or the idle check Command.
---

# Verify wall idle return

- **Holding a page blocks every idle mode.** The pin is another
  `data-prevent-idle` blocker. Releasing it starts a complete interval.
  Changing a filter or week keeps the hold. A recipe ID identifies a page,
  even in a search parameter. A page change, reload or disabling the
  last applicable mode removes it.
- **Dialogs, pending work and hidden pages defer idle behavior.** The
  slideshow also waits for the kitchen timer guard to report clear.
  In the current UI that means the timer state has loaded and there
  are no expired timers awaiting acknowledgement.
- **The dim clock has priority during the night schedule.** Outside
  the window, an enabled idle return takes an eligible page to Today
  first. Eligible wall pages can show the slideshow when its settings
  are enabled for this display. Today can show the slideshow after its
  own idle interval. The dim clock has its own enable setting.
- **Wake clears the cover and starts a fresh interval.** A wake, a
  changed availability report or a changed night-window sample
  interrupts an in-flight idle check. If an old reply still arrives,
  the controller ignores its key.
- **Watchers follow the current page and Model.** Wall pages observe
  availability. Visible wall pages with an enabled schedule sample
  the night window. The night clock owns the document key listener
  while it is showing. The idle detector backs off while a cover is
  showing or there is no eligible mode.

This folder contains a TLA+ model checked by
[everystate](https://github.com/mattzcarey/everystate) at the workspace pin,
0.4.13. Browser tests exercise the running Effect UI controller.

## What is verified

| Property                | In one sentence                                                                                                                             | Harm if it breaks                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `NoIdleWhileBlocked`    | An observed dialog, edit or hidden page prevents idle return and both covers, and an uncleared timer guard prevents the slideshow.          | Idle behavior can take over during household activity or hide a timer alert.       |
| `StaleNeverWins`        | An invalidated check can neither navigate nor apply an overlay.                                                                             | A late result can undo a wake or take over a fresh idle interval.                  |
| `WakeClears`            | Wake removes the overlay and keeps the display uncovered until another idle period starts.                                                  | A key press or touch leaves the household page inaccessible.                       |
| `NightAndPhotoPriority` | The clock follows the sampled night window, which takes priority over idle return and eligible photos.                                      | The wall can navigate or play a slideshow when it should dim.                      |
| `SubscriptionsGated`    | Availability, night samples, night wake keys, the timer guard and the detector run only when the corresponding route and Model permit them. | An unattended display keeps unnecessary work running or consumes keys while awake. |
| `EventuallyIdle`        | Given a stable eligible mode, a delivered route and no further wake or availability changes, the matching idle behavior eventually occurs.  | The wall stays on an unintended page or remains undimmed indefinitely.             |
| `TypeOK`                | All state stays in its modeled range.                                                                                                       | An invalid state can make the other checks misleading.                             |

- `Return.cfg` starts with idle return enabled and slideshow settings off.
- `Photos.cfg` starts with idle return off and allows slideshow settings.
- `Lag.cfg` allows both features and one delayed reply from an invalidated
  generation. An uninterrupted check that remains enabled eventually
  completes. An obsolete reply may sit in the queue indefinitely.

All three allow an enabled schedule, an inactive sample and an active sample.

- `WakeReminders.cfg` models a poll under a cover and two new appearances.
  The second represents a returned snooze. A timed appearance can have
  a lead threshold before the cover. An initial successful awake read
  remembers the existing timed item. If that read fails or is still
  pending, the first successful covered read may wake once for an unseen
  allowed item. Timed identities expire with their reminders. Chores use
  the cover and last-wake timestamps. Successful wakes restart the
  existing inactivity detector.

| Config        | Distinct states |
| ------------- | --------------: |
| Return        |           1,089 |
| Photos        |           2,439 |
| Lag           |          11,511 |
| WakeReminders |              49 |

| Property        | `Broken`        | Injected source fault                                            | Replay assertion                                                                             |
| --------------- | --------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `WakesAllowed`  | `drop-wake`     | Drop timed reminders whose lead began after the cover.           | A fresh reminder wakes after the initial awake read failed.                                  |
| `LateTimedWake` | `old-threshold` | Keep timed reminders only when their lead began after the cover. | A new timed item with a lead before the cover still wakes.                                   |
| `WakeOnce`      | `wake-repeat`   | Ignore the remembered timed identities.                          | The previously visible reminder stays covered, as does the same appearance after re-dimming. |
| `FreshRead`     | `wake-stale`    | Remove the wake read’s five-second timeout.                      | A six-second response leaves the cover on.                                                   |
| `AllowedOnly`   | `wake-blocked`  | Drop the allowance check when processing a poll.                 | A response carrying a denied reminder leaves the cover on.                                   |
| `Redims`        | `no-redim`      | Disable the inactivity detector after a reminder wake.           | The cover returns after the normal idle interval.                                            |

The mounted replay **wakes once for a late timed reminder with an initial
inbox that %s, then re-arms after snooze** caught each temporary source
fault. Its initial inbox variants load, fail, or stay pending through the
first cover.

## Run it

From the repo root:

```sh
pnpm verify:model wall-idle-return
```

- `wall-idle-return.test.ts` checks every property in every config, each
  property against a deliberate break, and the source fingerprint.
- `wall-idle-return.play.test.ts` mounts the real controller on
  `BrowserHost` in happy-dom, advances Effect's `TestClock`, and delays
  the real `CheckWallIdle` at its clock read. It verifies wake, blocking,
  night priority, rearming, subscription gating and stale result delivery.
  A mounted shell replay also checks pre-cover reminders, failed and slow
  reads, denied items, hidden-tab polling, re-dimming and a new appearance
  after snooze. Existing demo screensaver plays cover the wider integration.
- The conform run records `MessageLog.makeEncoded` frames during timer
  blocking, slideshow entry, handoff to the clock, waking, visibility
  changes and leaving for Settings. `wall-idle-return-trace.ts` projects
  the actual Models after updates, checks the run against `Photos.cfg`,
  and rejects a version of that run whose wake update leaves the clock
  covering the page.

To read a full counterexample, run one config:

```sh
pnpm exec everystate -config .agents/skills/verify-wall-idle-return/Lag.cfg \
  .agents/skills/verify-wall-idle-return/WallIdleReturn.tla
```

Add `-json` for a machine-readable trace. Exit status 12 is a safety
violation and 13 is a liveness violation.

## Read a counterexample

Use the action comments and the coverage record to retell the state changes
in code terms. The old availability race followed this sequence:

1. `BecameIdle` launches the check for the slideshow.
2. `ObservedAvailability` reports an open dialog and then reports it closed.
3. The check returns with the original key, which has become usable again.
   The slideshow covers the page before a fresh idle interval can elapse.

A liveness counterexample has a loop or stutters forever. Check whether the
detector, Command, or current reply remains enabled and what keeps it from
reaching the expected mode.

## Real bug or modeling error?

Replay the input sequence against the actual mounted controller. Delay the
read inside `CheckWallIdle` for a pending Command. For a reply already
queued, use the original key from Wire and deliver it to the mounted
controller. Assert the actual URL and visible cover.

- If it reproduces and contradicts a documented rule, keep the replay and
  make the smallest source fix.
- If it reproduces and the intended behavior is undecided, keep the
  property and record the reproduction with `it.fails`.
- If it cannot reproduce, correct the model. Read `failed.observation`
  and `nearest` when conform reports a mismatch. Keep the post-update
  Model as the source of observed state.

Preserve the rule and the reachable actions while investigating the trace.

## Does a change touch the verified code?

Review the model for changes to any part listed in the coverage record, the
spec and trace tests, or the everystate pin. The fingerprint test fails on
any change to a covered file. Review the diff from the commit that first
recorded the current fingerprint before replacing it:

```sh
skill=.agents/skills/verify-wall-idle-return/SKILL.md
[ "$(git rev-parse --is-shallow-repository)" = false ] || git fetch --unshallow
record=$(git show "HEAD:$skill" | rg '^\*\*Covered fingerprint:\*\* `sha256:[0-9a-f]{64}`$')
reviewed=$(git log -1 --format=%H -S "$record" -- "$skill")
[ -n "$reviewed" ] && git diff "$reviewed" -- \
  apps/web/src/components/app-shell/{wall-idle-return,app-shell}.ts \
  apps/web/src/domain/displays/night-schedule.ts \
  apps/web/src/displays/components/demo-screensaver.ts \
  apps/web/src/displays/services/{wall-idle-preference,display-preferences}.ts \
  apps/web/src/components/wall-night-clock.ts \
  apps/web/src/kitchen-timers/components/finished-timers.ts packages/components/src/idle-detector.ts
```

## Update the model for an intended change

1. Update the action corresponding to the code or add a new action for a
   new input. Use one action per independently scheduled step.
2. Write changed rules in plain language here and agree them before
   changing the properties.
3. Run the checker and replay any counterexample.
4. Extend the conform run and its Wire projection for new behavior.
5. Confirm a deliberate break still fails the relevant property and
   restore the passing config.
6. Update the coverage record and fingerprint.

## Bounds and assumptions

- **Pages.** Tasks represents all wall pages that can return to Today.
  Today and Settings represent a wall page already at the destination and
  an excluded page, respectively. Administration shares the Settings exclusion.
  External navigation and delivery of its route prop are separate actions. External navigations are spaced
  so the prior route prop can settle.
- **Availability.** One display, a visible or hidden document, a page hold, one bit
  for the combined interaction blockers and one for the timer
  guard. Hold changes are sampled with the DOM report. Reload and week
  changes are exercised in the browser. Preferences and each condition can change between other steps.
  The model's settings capture whether a schedule or enabled photo option
  is available. Night samples abstract time to day or night.
- **Generation.** The current check stores the mode it requested.
  Changing a meaningful report, sample or wake invalidates that check.
  `reply` distinguishes a pending check from a result ready to deliver.
  `late` holds a representative old overlay result in `Lag`. The model
  tracks key equality via this distinction. It omits numeric generations,
  which only increase, and the contents of their encoded keys.
- **Progress.** Weak fairness describes a running inactivity deadline,
  uninterrupted Command, and current result when each remains enabled.
  A liveness obligation assumes delivered, stable inputs and no further
  wake events. The minute sampler, DOM observer, router holds and service
  fetches are outside this progress guarantee.
- **Ghost state.** `woke` records the last wake since a new idle period.
  `invalidated`, `badStale`, `badBlocked` and `badPriority` record
  whether a deliberate break used an invalidated check or made a forbidden
  return. `Legacy` selects the missing invalidation, missing key check,
  bypassed blocker or hold, retained cover on wake, reversed priority, ungated key
  listener, missing deadline, or invalid overlay value.

## Not covered

- Multiple visits to the same URL before its first availability report,
  queued samples from replaced schedule revisions, mismatched display
  IDs and settings revisions, or subscription stream failure and retry.
- Boundary ticks where the Command's local clock has crossed a minute
  before its sampled window has updated. The guard rereads local time.
  DST conversion and real timer durations are outside the TLA+ model.
- Activity sampled within the detector's deadline delivery hop, pointer
  hit-testing, and the brief interval before DOM observer reports reach
  the Model. The Command performs its own live checks in those intervals.
- Private photo capability, rotation and image assets, focus restoration,
  key-release consumption, clock formatting, and kitchen timer behavior.
  The model consumes the kitchen timer guard's output. Existing browser
  plays exercise the shell's actual covers and wake controls.

## Coverage record

| Model action or projection                                                                    | Code                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Init`                                                                                        | `WallIdleReturnNoDeps.init`                                                                                                                                                                                                                               |
| `ExternalNavigation`, `ChangedRoute`                                                          | Router location changes and delivery of the route to the shell and `WallIdleReturnNoDeps` props                                                                                                                                                           |
| `ObservedAvailability`                                                                        | `observeAvailability` and `observePage` report visibility, DOM blockers including the page-keyed `WallHold`, timer readiness, scoped preferences and settings. `update.ObservedAvailability` retains or clears the cover and invalidates an active check. |
| `SampledNightWindow`                                                                          | `observeNightWindow`, `isNightScheduled`, and `update.SampledNightWindow` invalidate a check on a changed sample and hand an active slideshow to the clock.                                                                                               |
| `BecameIdle`                                                                                  | `IdleDetector.CheckedDeadline` and the child event mapped through the current `idleSession`; `update.BecameIdle` starts the Command.                                                                                                                      |
| `CheckWallIdle`                                                                               | Command rechecks the router, page and local time and may call `router.replace` for Today.                                                                                                                                                                 |
| `FinishedIdleCheck`, `FinishedStale`, `FinishedOffRoute`                                      | `update.FinishedIdleCheck` accepts the current session or ignores a stale reply.                                                                                                                                                                          |
| `WokeDisplay`                                                                                 | `IdleDetector.ObservedActivity`, the clock wake button and key subscription, or `CaptureScreensaverKeys` and `CaptureScreensaverWake`. `update.WokeDisplay` clears the cover and interrupts a check.                                                      |
| `Shown`, `WatchAvailability`, `WatchNightWindow`, `WatchWakeKeys`, `WatchTimers`, `TrackIdle` | `WallIdleReturnNoDeps.subscriptions` and `parts`, `AppShell` overlay and guard rendering, `FinishedTimers` guard output and `IdleDetector` subscriptions.                                                                                                 |
| `Poll`, reminder wake and re-dim                                                              | `ReminderCenter` checks each fresh wake-only response. `WallIdleReturnNoDeps.update.WokeForReminder` clears the current cover and starts a fresh idle interval.                                                                                           |
| Trace conversion                                                                              | `wallIdleTrace` in `apps/web/test/components/app-shell/wall-idle-return-trace.ts`                                                                                                                                                                         |

Covered paths are listed in `apps/web/test/components/app-shell/wall-idle-return-spec.ts`.

To record a new fingerprint, confirm each action against the changed code,
then run the tests. The fingerprint test must be the only failure. Replace
the single line below with the value printed by that failure and run the
tests again. The SHA-256 covers the path and content of each file and
survives squash merges and rebases.

**Covered fingerprint:** `sha256:fa770d6052c6ca31822f5a7dbc9194cce72295d9ea8d1f89dad6d6fbcf214dd3`
