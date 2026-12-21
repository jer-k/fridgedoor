---
name: verify-carousel-rotation
description: Model-check and conform the headless Carousel's autoplay rotation rules (who stopped rotation, what latches, what resumes). Use before and after any change to Carousel autoplay, the rotation button, focus or hover pauses, reduced motion, end-of-carousel stops, RequestedRotation, or the track's rotation timer in packages/components.
---

# Verify Carousel rotation

The Carousel's autoplay rules split on **who stopped rotation**.

- **A user stop latches.** The Pause button, or keyboard focus inside the
  carousel, latches locally until the user presses Play. Each requests
  `playing: false` through `RequestedRotation`, whose reason is only
  `"button"` or `"focus"`. Focus latches even while `playing` is already
  false, and Pause during a system hold latches as usual. Both are confirmed
  as intended.
- **A system hold asks for nothing.** Reduced motion, or the last stop of a
  non-looping carousel, holds rotation and emits nothing. The root shows it
  as `data-rotation-held="reduced-motion" | "end"`. It clears by itself when
  the condition ends, while `playing` is still true.
- **Temporary pauses resume by themselves:** hover, a hidden document, a
  collapsed viewport, dragging, a press that catches a free glide, or
  settling.

The consumer can always stop rotation with `playing: false`, but it can't
override a user stop with `playing: true`.

This folder holds a TLA+ model of those rules, checked by
[everystate](https://github.com/mattzcarey/everystate) (pinned at `0.4.13`,
a Rust TLC with a WASM API), and tests that tie the model to the real code.

## What is verified

| Property                       | In one sentence                                                                                                                                                                            | Harm if it breaks                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `NoAdvanceAfterUserStop`       | After a Pause press or a keyboard-focus stop, autoplay never advances until the user presses Play.                                                                                         | Slides keep moving after the user paused them, which fails WCAG 2.2.2.                     |
| `NoAutoplayUnderReducedMotion` | Autoplay never advances while reduced motion is on.                                                                                                                                        | Motion the user asked the system to remove.                                                |
| `EventuallyAdvances`           | If `playing` is true, there is no user stop, reduced motion is off, rotation is not at the end of a non-looping carousel, and no temporary pause holds, then autoplay eventually advances. | An unattended wall display stays paused forever.                                           |
| `NoRequestFromSystemHold`      | An end or reduced-motion hold never emits a `RequestedRotation`.                                                                                                                           | A system hold that asks an accepting consumer to stop, so `playing` turns off for good.    |
| `OnlyUserStopsLatch`           | The code's latch (`rotationBlocked`, or a focus stop still queued) holds exactly when the user stopped rotation.                                                                           | A system stop that latches (the liveness bug), or a user stop that doesn't (the WCAG bug). |
| `TypeOK`                       | Every variable stays in its declared range.                                                                                                                                                | The model drifted from the code's types.                                                   |

Each property is checked under three consumer configs:

- `Accept.cfg`: accepts every `RequestedRotation`, with weak fairness.
- `Refuse.cfg`: drops every request.
- `Lag.cfg`: may accept or drop a request at any later point, with no fairness.

## Run it

From the repo root:

```sh
pnpm vitest --run packages/components/test/carousel-rotation
```

This runs, in about 3 seconds (all of it is also in `pnpm check`):

- `carousel-rotation.test.ts`: the model check on all three configs, plus
  able-to-fail checks. Each legacy switch must break the property it names.
- `carousel-rotation.play.test.ts`: the replayed counterexamples against the
  real Carousel (`BrowserHost` in happy-dom with fake timers; `TestHost`
  never runs the viewport mount that owns the timer), plus a conform test.
  The conform test records the Carousel's Wire frames with
  `MessageLog.makeEncoded` across autoplay, hover, focus, Pause, Play, a
  refused request, document visibility, a reduced-motion hold, reaching the end hold, Pause and
  Play at the end, and moving back. Replays also check that holds emit no
  `RequestedRotation`, set `data-rotation-held`, and keep the announcer
  polite. `carousel-rotation-trace.ts` turns those frames into
  everystate JSON Lines, and the run must conform to `Refuse.cfg`. The
  converter takes each observed state from the Model after the update,
  never from the message, and the test checks that a trace whose Model
  stored the wrong hold does not conform. Positions in the trace are slide
  indices, so the converter only accepts one stop per slide with the
  requested `loop`, and throws on any other measured geometry. The model
  itself covers grouped stops; the conform run does not.

To read a full counterexample, use the CLI on one config:

```sh
pnpm exec everystate -config .agents/skills/verify-carousel-rotation/Refuse.cfg \
  .agents/skills/verify-carousel-rotation/CarouselRotation.tla
```

Add `-json` for machine-readable output. Exit status 12 is a safety
violation and 13 is liveness. If the pstack plugin is installed, read the
result with pstack's `$statechart` skill. It tells each violation as its
shortest path in plain words. The passing model is over its chart budget,
so to draw a chart, shrink the `positions` bounds first.

## Read a counterexample

Each step is named after an action in `CarouselRotation.tla`, and every
action has a comment that names its code (see the coverage record). Tell the
path in the code's words. For example, the pre-fix Pause bug (commit
`051e179`) was:

1. `PressedRotation`: the user presses Pause. `update.PressedRotation` sets
   `rotationBlocked: false` and only requests `playing: false`.
2. `ConsumerRefuses`: the consumer drops the request.
3. `AutoplayTick`: the track's `armRotation` timer fires, because nothing
   local stopped it. Autoplay advances after a user stop.

A liveness counterexample ends in a loop that never takes `Navigated`. Look
at which guard of `AutoplayTick` stays false while `Eligible` holds.

## Real bug or modeling error?

Replay the path against the real code as a test in
`carousel-rotation.play.test.ts`, one step for each action: `click`,
`focus`, `hover`, `setReduced`, `setProps` and `advance`. Use the existing
tests as templates.

- **It reproduces**: it is a real bug. Keep the test, fix the code, and keep
  the property as it is.
- **It does not reproduce**: assume the model is wrong. Find the code that
  makes the step impossible and fix that action's guard or effect.
- **The conform test reports `mismatch`**: the code did something the model
  forbids. Read `failed.observation` and `nearest`, open the code for that
  step, and fix the model. (This is how the model learned that a Pause or
  Play re-arms and re-reports the hold, so Play at the end reports the end
  hold again.)
  Never relax the trace converter to hide a mismatch.
- **A test fails only in ordering**: test helpers must `settle` before
  recording an input, and `settle` flushes 0 ms timers. Effect's scheduler
  hop runs on a timer, and under fake timers an unflushed hop puts Wire
  frames in an order a browser can't produce.

Never weaken a property, add fairness, or narrow `Next` just to make a check
pass.

## Does a change touch the verified code?

Yes, if it changes any of:

- `packages/components/src/carousel-state.ts`: `rotationBlocked`,
  `rotationHeld`, `RotationHold`, `playing`, the update for `Navigated`
  (autoplay), `FocusedWithin`, `ChangedRotationHold` or `PressedRotation`,
  or `RequestedRotation`.
- `packages/components/src/track-carousel.ts`: `armRotation`, `rotationHold`,
  `hold`, `focusPending`, `onFocus`, `setHovered`, `visibility`,
  `reduced`, `changedMotion`, `measure` (`size`), `caught`, or the rotation
  parts of `sync`.
- `packages/components/src/carousel.ts`: how the rotation button or root wires
  those messages, what the button shows, `data-rotation-held`, or the
  announcer's `aria-live`.
- The rotation tests, this folder, or the `everystate` pin.

You don't have to remember to check. The coverage record ends with a
fingerprint of the covered files, and `carousel-rotation.test.ts` (part of
`pnpm check`) fails when any of them changes without the fingerprint being
updated. Its message prints the new fingerprint.

Any edit to a covered file fails it, including ones that don't touch
rotation. To see what changed since the model was last confirmed, diff
against the commit that recorded the current fingerprint. It contains the
code that was reviewed, even after a squash merge. Run this before you
replace the record. It reads the committed record, needs full history (a
shallow clone can report the wrong commit), and prints nothing if no commit
recorded it:

```sh
skill=.agents/skills/verify-carousel-rotation/SKILL.md
[ "$(git rev-parse --is-shallow-repository)" = false ] || git fetch --unshallow
record=$(git show "HEAD:$skill" | grep -E '^\*\*Covered fingerprint:\*\* `sha256:[0-9a-f]{64}`$')
reviewed=$(git log -1 --format=%H -S "$record" -- "$skill")
[ -n "$reviewed" ] && git diff "$reviewed" -- packages/components/src/carousel-state.ts \
  packages/components/src/track-carousel.ts packages/components/src/carousel.ts
```

If the diff doesn't reach anything the coverage record names, go straight to
recording the new fingerprint (below). Otherwise update the model first.

## Update the model for an intended change

1. Change the action that names the code you changed, and keep one
   indivisible code step as one action. Add an action if the code adds an
   input that reaches rotation.
2. If a rule changes, change the property's sentence here first. Then change
   the property, and agree the new rule with the user.
3. Run the command. If a property fails, replay it before you believe it.
4. Extend the conform run in `carousel-rotation.play.test.ts` to drive the
   new behaviour, and extend `rotationTrace` if a new Wire message matters.
5. Re-run the able-to-fail check: break the new code on purpose and confirm
   that a test fails, then revert.
6. Update the coverage record, then the covered fingerprint.

## Bounds and assumptions

- **Positions**: index 0 to 2, 2 or 3 stops, looping or not. A position is a
  snap stop, so grouped slides (`slidesToScroll`) count as one stop.
  `SetPosition` is any controlled index or slide-list change, at any time:
  an accepted `RequestedIndex`, a parent's own change, or new slides.
- **Time is abstract.** `AutoplayTick` is "the interval elapsed while armed".
  Weak fairness on it means a timer that stays armed eventually fires. Fresh
  intervals after a pause, and the interval length, aren't modeled. The
  countdown is a DOM projection of the arm guards and has no Wire message
  or effect on the timer. The conform run also checks the countdown at
  mounted checkpoints. Play and E2E cover its cycle and duration.
- **One mount message at a time.** A `FocusedWithin`, a
  `ChangedRotationHold` or an autoplay `Navigated` the track sends reaches
  the update before the next input (`Settled` in the model). In a browser the gap
  is one Effect scheduler hop (`setTimeout(0)`), too short for a human
  input. The tests keep this true by flushing 0 ms timers in `settle`.
- **Temporary pauses** are a set (`hover`, `hidden`, `collapsed`, `caught`)
  plus the track's `motion`, each toggled freely. An end hold needs a
  measured viewport, so it doesn't show while collapsed.
- **The consumer** also sets `playing` at any time (`SetPlaying`), apart
  from answering requests.
- **Ghost variables** don't exist in the code: `userStopped`, `advanced`,
  `badUserAdvance`, `badReducedAdvance` and `badSystemRequest` (set when a
  hold change emits a request). `held` is the track's `held`
  and the Model's `rotationHeld`, `focusQueued` is a pending
  `FocusedWithin`, `tick` is a pending autoplay `Navigated`, and `request`
  is a pending `RequestedRotation` (a user's Pause or Play only).
- **Legacy switches** (`LegacyButton`, `LegacyFocus`, `LegacySystem`,
  `HonorReduced`) reproduce the code before the fix (commit `051e179`) and
  the scratch breaks. `LegacySystem` makes a hold latch and request a pause,
  as the old `InterruptedRotation` did, and `LegacySystem = "request"`
  makes a hold request a pause without latching. The shipped configs keep them at
  `FALSE`, `"none"` and `TRUE`. `carousel-rotation.test.ts` flips each one and expects its property
  to fail.

## Not covered

- An input that lands inside the one-hop gap above. A focus or
  reduced-motion change in the same few milliseconds as a timer expiry can
  let that one in-flight advance land. A Pause press or `playing: false` in
  that gap is caught by the update's guard on autoplay `Navigated`, but the
  model doesn't explore that interleaving.
- An opt-in `resumeAfterIdle`. It doesn't exist.
- Several carousels on one page, or interactions between them.
- Real CSS timing, fade and slide animations, and the `Pager`.
- The rotation button's label and tab order, and `data-rotation-held` on
  the real DOM. The replays and E2E specs cover these, not the model.
- The timer's own recheck of `document.hidden`. With `pauseOnHover: false`,
  hover is not a pause and doesn't rearm the timer, so moving the pointer
  can't postpone an advance. A replay covers this; the model has no hover
  action for it.

## Coverage record

| Model action                         | Code                                                                                                                                            |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `Init`                               | `carouselBehavior.init`, `trackCarousel` setup (`held` seeded from the Model's `rotationHeld`) and its first `reduced()` arm                    |
| `AutoplayTick`                       | `armRotation` guards and its `setTimeout` callback in `track-carousel.ts`. The same guards publish or clear the CSS countdown.                  |
| `Navigated`                          | `carouselBehavior.update.Navigated`, autoplay branch and guard                                                                                  |
| `FocusIn`                            | `onFocus` (`:focus-visible`, `focusPending`), then `armRotation`                                                                                |
| `FocusedWithin`                      | `carouselBehavior.update.FocusedWithin`                                                                                                         |
| `ChangedRotationHold`                | `rotationHold` and `hold` in `armRotation`, then `update.ChangedRotationHold`, shown by `data-rotation-held`                                    |
| `PressedRotation`                    | `carouselBehavior.update.PressedRotation`, then `sync` re-arming                                                                                |
| `ConsumerAccepts`, `ConsumerRefuses` | the parent's `onEmit.RequestedRotation`, then `sync`                                                                                            |
| `SetPlaying`                         | `sync` (`rotationChanged`), then `armRotation`                                                                                                  |
| `SetReduced`                         | `reduced` (the `prefers-reduced-motion` change listener)                                                                                        |
| `SetPosition`                        | `sync` (index and layout changes), `measure` (also mid-swipe), `rotationHold` (`end`)                                                           |
| `SetTemporary`                       | `setHovered` (only when `pauseOnHover`), `visibility`, `measure` (`size === 0`), the swipe `candidate`/`abandoned`/`start` callbacks (`caught`) |
| `ChangedMotion`                      | `changedMotion` (swipe, wheel and settle)                                                                                                       |
| Trace conversion                     | `rotationTrace` in `carousel-rotation-trace.ts`                                                                                                 |

Files covered: `packages/components/src/carousel-state.ts`,
`packages/components/src/track-carousel.ts`, `packages/components/src/carousel.ts`.

**Covered fingerprint:** `sha256:e55e8a14334e0bf51fb1741047fdf95f1a902a4498b6b535bc1b3229d1a24fde`

To record a new fingerprint:

1. Confirm, action by action, that the model describes the covered code as
   it now stands.
2. Run the command. The fingerprint test must be its only failure.
3. Replace the line above with the value that test prints. Keep exactly one
   such line, because the test rejects duplicates.
4. Run the command again. Everything must pass.

The fingerprint is a SHA-256 over each covered path and its contents
(`coverageFingerprint` in `carousel-rotation-spec.ts`), so it doesn't depend
on commit history.
