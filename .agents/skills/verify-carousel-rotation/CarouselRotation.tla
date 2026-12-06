---- MODULE CarouselRotation ----
\* Autoplay rotation of the headless Carousel in packages/components.
\* Each action names the code it describes. See SKILL.md for the coverage
\* record, bounds and assumptions.
EXTENDS Naturals

\* Consumer: "accept", "refuse" or "lag".
\* LegacyButton, LegacyFocus, LegacySystem and HonorReduced reproduce the
\* pre-fix code and the scratch breaks. The shipped configs keep them at
\* FALSE, FALSE, "none" and TRUE.
CONSTANTS Consumer, LegacyButton, LegacySystem, LegacyFocus, HonorReduced

VARIABLES playing, blocked, userStopped, focusQueued, request, held,
          reduced, position, temporary, tick, advanced, badUserAdvance, badReducedAdvance,
          badSystemRequest

vars == <<playing, blocked, userStopped, focusQueued, request, held,
          reduced, position, temporary, tick, advanced, badUserAdvance, badReducedAdvance, badSystemRequest>>

requests == {"none", "play", "pause"}
holds == {"none", "end", "reduced-motion"}
pauses == {"hover", "hidden", "collapsed", "caught"}
motions == {"idle", "swiping", "settling"}
positions == { [index |-> i, count |-> n, loop |-> l] :
               i \in 0..2, n \in 2..3, l \in BOOLEAN }

Paused == temporary.conditions /= {} \/ temporary.motion /= "idle"
AtEnd == ~position.loop /\ position.index = position.count - 1
Eligible == playing /\ ~userStopped /\ ~reduced /\ ~AtEnd /\ ~Paused

\* trackCarousel.rotationHold, as armRotation reports it through hold().
HoldReason ==
  IF ~playing \/ blocked \/ focusQueued THEN "none"
  ELSE IF reduced /\ HonorReduced THEN "reduced-motion"
  ELSE IF AtEnd /\ "collapsed" \notin temporary.conditions THEN "end"
  ELSE "none"

\* No mount message is waiting for the update, so the next input may happen.
Settled == ~tick /\ ~focusQueued /\ held = HoldReason

\* carouselBehavior.init and the first measured, visible, idle viewport.
Init ==
  /\ playing = TRUE /\ blocked = FALSE /\ userStopped = FALSE
  /\ focusQueued = FALSE /\ request = "none" /\ held = "none"
  /\ reduced = FALSE /\ position \in { [index |-> 0, count |-> n, loop |-> FALSE] : n \in 2..3 }
  /\ temporary = [conditions |-> {}, motion |-> "idle"] /\ tick = FALSE /\ advanced = FALSE
  /\ badUserAdvance = FALSE /\ badReducedAdvance = FALSE /\ badSystemRequest = FALSE

\* trackCarousel.armRotation's setTimeout callback sends an autoplay Navigated.
\* The arm and its cancellation are the guards. One timer message is
\* outstanding at a time, and it reaches the update before the next input.
\* The DOM countdown projects the arm guards. Its paint and alternating
\* animation names do not feed back into the timeout or the model.
AutoplayTick ==
  /\ Settled
  /\ playing /\ ~blocked /\ (~reduced \/ ~HonorReduced)
  /\ ~AtEnd /\ ~Paused
  /\ (Consumer /= "accept" \/ request = "none")
  /\ tick' = TRUE
  /\ badUserAdvance' = (badUserAdvance \/ userStopped)
  /\ badReducedAdvance' = (badReducedAdvance \/ reduced)
  /\ UNCHANGED <<playing, blocked, userStopped, focusQueued, request, held,
                 reduced, position, temporary, advanced, badSystemRequest>>

\* carouselBehavior.update.Navigated, autoplay branch: emits RequestedIndex.
\* The consumer's answer is a later SetPosition.
NextIndex == IF position.index = position.count - 1 THEN 0 ELSE position.index + 1
Navigated(index) ==
  /\ tick /\ index = NextIndex
  /\ tick' = FALSE /\ advanced' = ~advanced
  /\ UNCHANGED <<playing, blocked, userStopped, focusQueued, request, held,
                 reduced, position, temporary, badUserAdvance, badReducedAdvance, badSystemRequest>>

\* trackCarousel.onFocus: a :focus-visible target sets focusPending, rearms
\* (which clears any hold) and sends FocusedWithin.
FocusIn ==
  /\ Settled /\ ~blocked
  /\ userStopped' = TRUE
  /\ focusQueued' = ~(LegacyFocus /\ ~playing)
  /\ UNCHANGED <<playing, blocked, request, held, reduced, position,
                 temporary, tick, advanced, badUserAdvance, badReducedAdvance, badSystemRequest>>

\* carouselBehavior.update.FocusedWithin latches, and asks the consumer to
\* pause if it is playing.
FocusedWithin ==
  /\ focusQueued
  /\ blocked' = TRUE
  /\ request' = IF playing THEN "pause" ELSE request
  /\ focusQueued' = FALSE
  /\ UNCHANGED <<playing, userStopped, held, reduced, position, temporary,
                 tick, advanced, badUserAdvance, badReducedAdvance, badSystemRequest>>

\* trackCarousel.hold sends ChangedRotationHold when rotationHold changes, and
\* carouselBehavior.update.ChangedRotationHold stores it with no request.
\* LegacySystem makes the hold latch and request a pause, as before the fix,
\* and "request" makes every hold request a pause without latching.
ChangedRotationHold(reason) ==
  /\ ~tick /\ reason = HoldReason /\ reason /= held
  /\ held' = reason
  /\ LET latch == reason /= "none" /\ (LegacySystem = "all" \/ LegacySystem = reason)
         asks == reason /= "none" /\ playing /\ (latch \/ LegacySystem = "request") IN
     /\ blocked' = (blocked \/ latch)
     /\ request' = IF asks THEN "pause" ELSE request
     /\ badSystemRequest' = (badSystemRequest \/ asks)
  /\ UNCHANGED <<playing, userStopped, focusQueued, reduced, position, temporary,
                 tick, advanced, badUserAdvance, badReducedAdvance>>

\* carouselBehavior.update.PressedRotation: Pause latches, Play clears the
\* latch, and each asks the consumer. trackCarousel.sync then rearms.
PressedRotation ==
  /\ Settled
  /\ LET wantPlay == ~playing \/ blocked IN
     /\ blocked' = (~wantPlay /\ ~LegacyButton)
     /\ userStopped' = ~wantPlay
     /\ request' = IF wantPlay THEN "play" ELSE "pause"
  /\ UNCHANGED <<playing, focusQueued, held, reduced, position, temporary,
                 tick, advanced, badUserAdvance, badReducedAdvance, badSystemRequest>>

\* The parent's onEmit.RequestedRotation sets playing; trackCarousel.sync rearms.
ConsumerAccepts ==
  /\ Consumer /= "refuse" /\ request /= "none" /\ Settled
  /\ playing' = (request = "play") /\ request' = "none"
  /\ UNCHANGED <<blocked, userStopped, focusQueued, held, reduced, position, temporary,
                 tick, advanced, badUserAdvance, badReducedAdvance, badSystemRequest>>

\* The parent drops a request. A lagging parent may still accept it later.
ConsumerRefuses ==
  /\ Consumer /= "accept" /\ request /= "none"
  /\ request' = "none"
  /\ UNCHANGED <<playing, blocked, userStopped, focusQueued, held, reduced,
                 position, temporary, tick, advanced, badUserAdvance, badReducedAdvance, badSystemRequest>>

\* The parent changes its playing prop on its own; trackCarousel.sync rearms.
SetPlaying(value) ==
  /\ Settled /\ value /= playing
  /\ playing' = value
  /\ UNCHANGED <<blocked, userStopped, focusQueued, request, held, reduced, position,
                 temporary, tick, advanced, badUserAdvance, badReducedAdvance, badSystemRequest>>

\* trackCarousel.reduced reacts to the prefers-reduced-motion change and rearms.
SetReduced(value) ==
  /\ Settled /\ reduced /= value
  /\ reduced' = value
  /\ UNCHANGED <<playing, blocked, userStopped, focusQueued, request, held, position,
                 temporary, tick, advanced, badUserAdvance, badReducedAdvance, badSystemRequest>>

\* trackCarousel.sync and measure apply the controlled index and slide geometry.
SetPosition(next) ==
  /\ Settled /\ next /= position /\ next.index < next.count
  /\ position' = next
  /\ UNCHANGED <<playing, blocked, userStopped, focusQueued, request, held, reduced,
                 temporary, tick, advanced, badUserAdvance, badReducedAdvance, badSystemRequest>>

\* onEnter/onLeave (hover), visibility (hidden), measure (size === 0 is
\* collapsed) and the swipe callbacks that catch a glide (caught). Each rearms.
SetTemporary(kind, on) ==
  /\ Settled /\ on /= (kind \in temporary.conditions)
  /\ temporary' = [temporary EXCEPT !.conditions =
                     IF on THEN @ \cup {kind} ELSE @ \ {kind}]
  /\ UNCHANGED <<playing, blocked, userStopped, focusQueued, request, held,
                 reduced, position, tick, advanced, badUserAdvance, badReducedAdvance, badSystemRequest>>

\* trackCarousel.changedMotion sends ChangedMotion, then rearms in the same
\* step, so the hold it reports may follow it.
ChangedMotion(value) ==
  /\ ~tick /\ ~focusQueued /\ temporary.motion /= value
  /\ temporary' = [temporary EXCEPT !.motion = value]
  /\ UNCHANGED <<playing, blocked, userStopped, focusQueued, request, held, reduced,
                 position, tick, advanced, badUserAdvance, badReducedAdvance, badSystemRequest>>

Next ==
  \/ AutoplayTick
  \/ \E index \in 0..2 : Navigated(index)
  \/ FocusIn \/ FocusedWithin
  \/ \E reason \in holds : ChangedRotationHold(reason)
  \/ PressedRotation \/ ConsumerAccepts \/ ConsumerRefuses
  \/ \E value \in BOOLEAN : (SetPlaying(value) \/ SetReduced(value))
  \/ \E next \in positions : SetPosition(next)
  \/ \E kind \in pauses, on \in BOOLEAN : SetTemporary(kind, on)
  \/ \E value \in motions : ChangedMotion(value)

Spec == Init /\ [][Next]_vars
        /\ WF_vars(\E index \in 0..2 : Navigated(index))
        /\ WF_vars(FocusedWithin)
        /\ WF_vars(\E reason \in holds : ChangedRotationHold(reason))
        /\ WF_vars(AutoplayTick)
        /\ (Consumer = "accept" => WF_vars(ConsumerAccepts))

TypeOK ==
  /\ <<playing, blocked, userStopped, focusQueued, reduced, tick, advanced,
       badUserAdvance, badReducedAdvance, badSystemRequest>>
     \in BOOLEAN \X BOOLEAN \X BOOLEAN \X BOOLEAN \X BOOLEAN \X BOOLEAN \X BOOLEAN
         \X BOOLEAN \X BOOLEAN \X BOOLEAN
  /\ request \in requests /\ held \in holds
  /\ temporary \in [conditions : SUBSET pauses, motion : motions]
  /\ position \in positions /\ position.index < position.count

\* rotationBlocked, or a focus stop still queued, holds exactly when the user stopped rotation.
OnlyUserStopsLatch == userStopped <=> (blocked \/ focusQueued)
NoAdvanceAfterUserStop == ~badUserAdvance
NoAutoplayUnderReducedMotion == ~badReducedAdvance
\* An end or reduced-motion hold never asks the consumer to change playing.
NoRequestFromSystemHold == ~badSystemRequest
EventuallyAdvances ==
  \A value \in BOOLEAN : (Eligible /\ advanced = value) ~> (~Eligible \/ advanced /= value)
====
