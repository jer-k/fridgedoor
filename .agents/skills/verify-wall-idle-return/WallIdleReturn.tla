---- MODULE WallIdleReturn ----
EXTENDS Naturals
CONSTANTS ReturnEnabled, PhotosEnabled, Lag, Legacy
VARIABLES route, location, availability, window, overlay, checking, requested, reply, late,
          woke, invalidated, badStale, badBlocked, badPriority

vars == <<route, location, availability, window, overlay, checking, requested, reply, late,
          woke, invalidated, badStale, badBlocked, badPriority>>

wallPages == {"tasks", "today"}
pages == wallPages \cup {"settings"}
overlays == {"none", "night", "screensaver"}
windows == {"none", "day", "night"}
replies == overlays \cup {"pending"}
initial == [page |-> "none", held |-> FALSE, visible |-> FALSE, unblocked |-> FALSE,
            returning |-> FALSE, schedule |-> "missing", photos |-> FALSE, timersClear |-> FALSE]
reports == [page : wallPages, held : BOOLEAN, visible : BOOLEAN, unblocked : BOOLEAN, returning : BOOLEAN,
            schedule : {"missing", "off", "on"}, photos : BOOLEAN, timersClear : BOOLEAN]

Scheduled(a) == a.visible /\ a.schedule = "on"
AvailablePhotos(a) == a.visible /\ ~a.returning /\ a.schedule /= "missing" /\ a.photos
PhotoWindow(a, w) == ~Scheduled(a) \/ w = "day"
Night(a, w) == Scheduled(a) /\ w = "night"
Mode(a, w) ==
  IF (~a.unblocked /\ ~(Legacy = "hold" /\ a.held)) \/ (Scheduled(a) /\ w = "none") THEN "none"
  ELSE IF Night(a, w) THEN "night"
  ELSE IF a.returning THEN "today"
  ELSE IF AvailablePhotos(a) /\ a.timersClear THEN "screensaver"
  ELSE "none"

ShowingPhotos(a, w, o) ==
  o = "screensaver" /\ a.unblocked /\ AvailablePhotos(a) /\ a.timersClear /\ ~Night(a, w)

OnRoute == route \in wallPages /\ availability.page = route
Expected == IF OnRoute THEN Mode(availability, window) ELSE "none"
Session ==
  IF Legacy = "blocked" /\ OnRoute /\ availability.visible /\ availability.returning
     /\ Expected = "none" /\ ~availability.unblocked THEN "today"
  ELSE IF Legacy = "priority" /\ Expected = "night" /\ availability.returning THEN "today"
  ELSE Expected
Shown ==
  IF OnRoute /\ overlay = "night" /\ Expected = "night" THEN "night"
  ELSE IF OnRoute /\ ShowingPhotos(availability, window, overlay) THEN "screensaver"
  ELSE "none"

\* WallIdleReturn.subscriptions and parts. The timer guard learns timer status even when blocked.
WatchAvailability == route \in wallPages
WatchNightWindow == OnRoute /\ Scheduled(availability)
WatchWakeKeys == Shown = "night" \/ Legacy = "keys"
WatchTimers == OnRoute /\ (Shown = "screensaver" \/
                (AvailablePhotos(availability) /\ PhotoWindow(availability, window)))
TrackIdle == Session /= "none" /\ Shown = "none" /\ Legacy /= "deadline"

\* WallIdleReturn.init, before the first availability report.
Init ==
  /\ route = "tasks" /\ location = route /\ availability = initial
  /\ window = "none" /\ overlay = "none" /\ checking = FALSE
  /\ requested = "none" /\ reply = "none" /\ late = "none"
  /\ woke = FALSE /\ invalidated = FALSE
  /\ badStale = FALSE /\ badBlocked = FALSE /\ badPriority = FALSE

\* The household Router changes location outside CheckWallIdle.
ExternalNavigation(page) ==
  /\ location = route /\ page /= location /\ location' = page
  /\ UNCHANGED <<route, availability, window, overlay, checking, requested, reply, late,
                 woke, invalidated, badStale, badBlocked, badPriority>>

\* The routed parent passes the Router's published location to WallIdleReturn.
ChangedRoute(page) ==
  /\ page = location /\ page /= route /\ route' = page
  /\ UNCHANGED <<location, availability, window, overlay, checking, requested, reply, late,
                 woke, invalidated, badStale, badBlocked, badPriority>>

\* CheckWallIdle interruption and generation change invalidate the in-flight check.
\* The lag variant can also deliver one reply already queued before interruption.
Invalidate ==
  /\ checking' = (checking /\ Legacy = "invalidate")
  /\ requested' = IF checking' THEN requested ELSE "none"
  /\ reply' = IF checking' THEN reply ELSE "none"
  /\ invalidated' = checking'
  /\ late' = IF Lag /\ checking /\ reply \in overlays \ { "none" } THEN reply ELSE late

\* observePage bootstraps storage preferences, then its services resolve independently.
\* After bootstrap, individual DOM or preference changes can arrive in any order.
FirstReport(a) ==
  ~a.held /\ a.schedule = "missing" /\ ~a.photos /\ ~a.timersClear /\
  a.returning = (ReturnEnabled /\ a.page = "tasks")
CanHold(a) == a.returning \/ a.schedule = "on" \/ a.photos
Allowed(a) == a.visible /\ CanHold(a) /\ ~a.held
WithUnblocked(old, next) ==
  IF ~Allowed(next) THEN { [next EXCEPT !.unblocked = FALSE, !.held = old.held /\ CanHold(next)] }
  ELSE IF Allowed(old) THEN { [next EXCEPT !.unblocked = old.unblocked] }
  ELSE { [next EXCEPT !.unblocked = value] : value \in BOOLEAN }

Changes(a) ==
  (UNION { WithUnblocked(a, candidate) :
    candidate \in
      { [a EXCEPT !.visible = ~@],
        [a EXCEPT !.returning = ~@],
        [a EXCEPT !.schedule = "on"],
        [a EXCEPT !.schedule = "off"] }
      \cup { [a EXCEPT !.photos = ~@, !.timersClear = clear] : clear \in BOOLEAN } })
  \cup { [a EXCEPT !.held = ~@, !.unblocked = clear] : clear \in BOOLEAN }
  \cup { [a EXCEPT !.unblocked = ~@], [a EXCEPT !.timersClear = ~@] }

Reportable(a) ==
  /\ (a.held => CanHold(a) /\ ~a.unblocked)
  /\ (~a.visible => ~a.unblocked)
  /\ (~a.returning /\ a.schedule /= "on" /\ ~a.photos => ~a.unblocked)
  /\ (a.returning => ReturnEnabled /\ a.page = "tasks")
  /\ (a.photos => PhotosEnabled)
  /\ (~a.photos => ~a.timersClear)

\* WallIdleReturn.update.ObservedAvailability, including overlay retention on the same visit.
ObservedAvailability(a) ==
  IF a = availability THEN UNCHANGED vars ELSE
  /\ a.page = route /\ Reportable(a)
  /\ IF availability.page /= route THEN FirstReport(a)
     ELSE a \in Changes(availability)
  /\ availability' = a
  /\ window' = IF Scheduled(a) /\ Scheduled(availability) /\ a.page = availability.page
               THEN window ELSE "none"
  /\ overlay' = IF a.page = availability.page /\
       ((overlay = "night" /\ Mode(a, window') = "night") \/
        (ShowingPhotos(availability, window, overlay) /\ ShowingPhotos(a, window', overlay)))
       THEN overlay ELSE "none"
  /\ Invalidate
  /\ UNCHANGED <<route, location, woke, badStale, badBlocked, badPriority>>

\* WallIdleReturn.update.SampledNightWindow, for the scheduled key report.
SampledNightWindow(sample) ==
  /\ WatchNightWindow /\ sample /= window
  /\ window' = sample
  /\ LET mode == Mode(availability, sample) IN
       overlay' = IF mode = "night" /\ overlay = "screensaver" THEN "night"
                  ELSE IF mode = overlay THEN overlay ELSE "none"
  /\ Invalidate
  /\ UNCHANGED <<route, location, availability, woke, badStale, badBlocked, badPriority>>

\* IdleDetector.CheckedDeadline emits BecameIdle; WallIdleReturn launches CheckWallIdle.
BecameIdle ==
  /\ TrackIdle /\ ~checking
  /\ checking' = TRUE /\ requested' = Session /\ reply' = "pending" /\ woke' = FALSE
  /\ UNCHANGED <<route, location, availability, window, overlay, late,
                 invalidated, badStale, badBlocked, badPriority>>

\* The CheckWallIdle Command performs the live recheck, including its synchronous
\* Router.replace, before it sends FinishedIdleCheck. Wall time agrees with the sample
\* here. Independent rejection before an availability report is covered in browser tests.
CheckWallIdle ==
  /\ checking /\ reply = "pending"
  /\ LET mode == IF location /= route \/ ~availability.visible \/
                       (~availability.unblocked /\ Legacy /= "blocked") THEN "none"
                   ELSE IF Night(availability, window) /\ Legacy /= "priority" THEN "night"
                   ELSE IF requested = "today" /\ availability.returning THEN "today"
                   ELSE IF requested = "screensaver" /\ AvailablePhotos(availability)
                           /\ availability.timersClear THEN "screensaver"
                   ELSE "none"
         returns == mode = "today"
     IN
     /\ location' = IF returns THEN "today" ELSE location
     /\ reply' = IF mode \in overlays THEN mode ELSE "none"
     /\ badStale' = (badStale \/ (invalidated /\ returns))
     /\ badBlocked' = (badBlocked \/ (returns /\ ~availability.unblocked))
     /\ badPriority' = (badPriority \/ (returns /\ Night(availability, window)))
  /\ UNCHANGED <<route, availability, window, overlay, checking, requested, late, woke, invalidated>>

\* WallIdleReturn.update.FinishedIdleCheck for the current key.
FinishedIdleCheck(result) ==
  /\ checking /\ reply = result /\ Expected /= "none"
  /\ overlay' = result /\ checking' = FALSE /\ requested' = "none" /\ reply' = "none"
  /\ badStale' = (badStale \/ (invalidated /\ result /= "none"))
  /\ invalidated' = FALSE
  /\ UNCHANGED <<route, location, availability, window, late, woke, badBlocked, badPriority>>

\* A delayed FinishedIdleCheck carries a key from a different generation.
FinishedStale(result) ==
  /\ Lag /\ late = result /\ result /= "none"
  /\ LET accepts == Legacy = "key" /\ checking /\ Expected /= "none" IN
     /\ overlay' = IF accepts THEN result ELSE overlay
     /\ badStale' = (badStale \/ accepts)
  /\ late' = "none"
  /\ UNCHANGED <<route, location, availability, window, checking, requested, reply,
                 woke, invalidated, badBlocked, badPriority>>

\* WallIdleReturn.update.WokeDisplay, from activity, the wake button or a key.
WokeDisplay ==
  /\ (checking \/ Shown /= "none")
  /\ overlay' = IF Legacy = "wake" THEN overlay ELSE IF Legacy = "type" THEN "bad" ELSE "none"
  /\ woke' = TRUE
  /\ checking' = FALSE /\ requested' = "none" /\ reply' = "none" /\ invalidated' = FALSE
  /\ late' = IF Lag /\ checking /\ reply \in overlays \ {"none"} THEN reply ELSE late
  /\ UNCHANGED <<route, location, availability, window, badStale, badBlocked, badPriority>>

\* A result from the prior route is ignored while the new page loads its first report.
FinishedOffRoute ==
  /\ checking /\ reply \in overlays /\ Expected = "none"
  /\ UNCHANGED vars

Next ==
  \/ \E page \in pages : (ExternalNavigation(page) \/ ChangedRoute(page))
  \/ \E a \in reports : ObservedAvailability(a)
  \/ \E sample \in {"day", "night"} : SampledNightWindow(sample)
  \/ BecameIdle \/ CheckWallIdle \/ WokeDisplay \/ FinishedOffRoute
  \/ \E result \in overlays : (FinishedIdleCheck(result) \/ FinishedStale(result))

Spec == Init /\ [][Next]_vars
        /\ WF_vars(BecameIdle)
        /\ WF_vars(CheckWallIdle)
        /\ WF_vars(\E result \in overlays : FinishedIdleCheck(result))

TypeOK ==
  /\ route \in pages /\ location \in pages /\ availability \in reports \cup {initial}
  /\ window \in windows /\ overlay \in overlays /\ checking \in BOOLEAN
  /\ requested \in overlays \cup {"today"} /\ reply \in replies /\ late \in overlays
  /\ <<woke, invalidated, badStale, badBlocked, badPriority>> \in BOOLEAN \X BOOLEAN \X BOOLEAN \X BOOLEAN \X BOOLEAN

NoIdleWhileBlocked ==
  /\ ~badBlocked
  /\ (availability.held => ~TrackIdle /\ Shown = "none")
  /\ (Shown /= "none" => availability.visible /\ availability.unblocked)
  /\ (Shown = "screensaver" => availability.timersClear)
StaleNeverWins == ~badStale
WakeClears == woke => overlay = "none"
NightAndPhotoPriority ==
  /\ ~badPriority
  /\ (Shown = "night" => Night(availability, window))
  /\ (Shown = "screensaver" => AvailablePhotos(availability) /\ ~Night(availability, window))
SubscriptionsGated ==
  /\ (WatchAvailability => route \in wallPages)
  /\ (WatchNightWindow => OnRoute /\ Scheduled(availability))
  /\ (WatchWakeKeys => Shown = "night")
  /\ (WatchTimers => OnRoute /\ AvailablePhotos(availability))
  /\ (TrackIdle => OnRoute /\ Session /= "none" /\ Shown = "none")
Reached(mode) == IF mode = "today" THEN location = "today" ELSE Shown = mode
Undisturbed == (UNCHANGED <<availability, window, route>>) /\ ~(woke' /\ ~woke)
EventuallyIdle ==
  \A mode \in {"today", "night", "screensaver"} :
    (<>[](Expected = mode /\ location = route) /\ <>[][Undisturbed]_vars) => []<>(Reached(mode))
====
