---- MODULE ReminderEligibility ----
EXTENDS Integers, FiniteSets

CONSTANTS Broken, TravelAndTasks
VARIABLES time, moved, travel, cycle, lifetime, renamed, status, enabled, quiet, saved, dismissalOK, isolationOK, checked
State == <<time, moved, travel, cycle, lifetime, renamed, status, enabled, quiet, saved, dismissalOK, isolationOK, checked>>

Displays == 1..2
Sources == IF TravelAndTasks THEN {"event", "departure", "chore"} ELSE {"event"}

DepartureBase == IF Broken = "merge-kinds" THEN 1 ELSE 3

Key(kind) ==
  CASE kind = "event" -> 1 + moved + (IF Broken = "title-identity" THEN 10 * renamed ELSE 0)
    [] kind = "departure" -> DepartureBase + 2 * moved + travel
    [] OTHER -> 7 + cycle + 2 * (IF Broken = "ignore-incarnation" THEN 0 ELSE lifetime)
Keys == 1..12

Init ==
  /\ time = 0 /\ moved = 0 /\ travel = 0 /\ cycle = 0 /\ lifetime = 0 /\ renamed = 0
  /\ status = "open" /\ enabled = TRUE /\ quiet = FALSE
  /\ checked = 0
  /\ dismissalOK = TRUE /\ isolationOK = TRUE
  /\ saved = [display \in Displays |-> [key \in Keys |-> 0]]

Due(kind) ==
  CASE kind = "event" -> time >= 1 + moved /\ time < 3 + moved /\ status # "cancelled"
    [] kind = "departure" -> time >= moved /\ time < 3 + moved /\ status # "cancelled"
    [] OTHER -> time >= cycle + 1 /\ status # "completed"

Available(kind) == enabled /\ ~quiet /\ Due(kind)
Action(display, kind) == saved[display][Key(kind)]

ItemVersion(display, kind) == IF Action(display, kind) = 0 THEN 0 ELSE 1
Expected(display) ==
  {kind \in Sources: Available(kind) /\ Action(display, kind) >= 0 /\ time >= Action(display, kind)}
Projection(display) ==
  {kind \in Sources:
     enabled /\ (~quiet \/ Broken = "ignore-quiet") /\ Due(kind)
     /\ (Action(display, kind) >= 0 \/ Broken = "show-dismissed")
     /\ (time >= Action(display, kind) \/ Broken = "early-return")
     /\ (kind # "chore" \/ Broken # "drop-chore")}
Versions(display) == [kind \in Projection(display) |-> ItemVersion(display, kind)]

Tick ==
  /\ time' \in 0..4 /\ time' # time
  /\ UNCHANGED <<moved, travel, cycle, lifetime, renamed, status, enabled, quiet, saved, dismissalOK, isolationOK, checked>>

Move ==
  /\ moved' = 1 - moved
  /\ UNCHANGED <<time, travel, cycle, lifetime, renamed, status, enabled, quiet, saved, dismissalOK, isolationOK, checked>>

Rename ==
  /\ renamed = 0 /\ renamed' = 1
  /\ UNCHANGED <<time, moved, travel, cycle, lifetime, status, enabled, quiet, saved, dismissalOK, isolationOK, checked>>

ChangeSource ==
  /\ TravelAndTasks
  /\ \/ travel = 0 /\ travel' = 1 /\ UNCHANGED <<cycle, lifetime>>
     \/ status = "completed" /\ cycle = 0 /\ cycle' = 1 /\ UNCHANGED <<travel, lifetime>>
     \/ lifetime = 0 /\ lifetime' = 1 /\ UNCHANGED <<travel, cycle>>
  /\ status' = "open"
  /\ UNCHANGED <<time, moved, renamed, enabled, quiet, saved, dismissalOK, isolationOK, checked>>

Status(value) ==
  /\ status' = value
  /\ UNCHANGED <<time, moved, travel, cycle, lifetime, renamed, enabled, quiet, saved, dismissalOK, isolationOK, checked>>

Toggle ==
  /\ \/ enabled' = ~enabled /\ UNCHANGED quiet
     \/ TravelAndTasks /\ quiet' = ~quiet /\ UNCHANGED enabled
  /\ saved' = IF Broken = "clear-dismissal" /\ enabled /\ ~enabled'
              THEN [display \in Displays |-> [key \in Keys |-> 0]] ELSE saved
  /\ dismissalOK' = (dismissalOK /\ \A display \in Displays, key \in Keys:
                         saved[display][key] = -1 => saved'[display][key] = -1)
  /\ UNCHANGED <<time, moved, travel, cycle, lifetime, renamed, status, isolationOK, checked>>

Act(display, kind, dismiss) ==
  /\ kind \in Projection(display)
  /\ Action(display, kind) = 0
  /\ ~TravelAndTasks
  /\ saved' = [saved EXCEPT ![display][Key(kind)] = IF dismiss THEN -1 ELSE time + 2,
                  ![3 - display][Key(kind)] =
                    IF Broken = "share-dismissal" /\ dismiss THEN -1 ELSE @]
  /\ isolationOK' = (isolationOK /\ saved'[3 - display] = saved[3 - display])
  /\ UNCHANGED <<time, moved, travel, cycle, lifetime, renamed, status, enabled, quiet, dismissalOK, checked>>

StableIdentity ==
  /\ Key("event") = 1 + moved
  /\ Key("departure") - DepartureBase = 2 * moved + travel
  /\ Key("chore") = 7 + cycle + 2 * lifetime
DistinctIdentity == Cardinality({Key(kind): kind \in Sources}) = Cardinality(Sources)
VisibleItems ==
  \A display \in Displays:
    {kind \in Projection(display): Action(display, kind) = 0}
      = {kind \in Expected(display): Action(display, kind) = 0}
SnoozeWindow ==
  \A display \in Displays, kind \in Sources:
    Action(display, kind) > 0 =>
      /\ (kind \in Projection(display)) = (kind \in Expected(display))
      /\ kind \in Projection(display) => Versions(display)[kind] = 1

CheckChore ==
  /\ TravelAndTasks /\ checked = 0 /\ "chore" \in Projection(1)
  /\ checked' = Key("chore")
  /\ UNCHANGED <<time, moved, travel, cycle, lifetime, renamed, status, enabled, quiet, saved,
                 dismissalOK, isolationOK>>

DeliverChore ==
  /\ checked > 0
  /\ saved' = [saved EXCEPT ![1][checked] = -1]
  /\ checked' = -1
  /\ UNCHANGED <<time, moved, travel, cycle, lifetime, renamed, status, enabled, quiet,
                 dismissalOK, isolationOK>>

DismissalLifetime ==
  /\ dismissalOK
  /\ \A display \in Displays: \A kind \in Projection(display): Action(display, kind) # -1
DisplayIsolation == isolationOK

Next ==
  \/ CheckChore \/ DeliverChore
  \/ Tick \/ Move \/ Rename \/ ChangeSource \/ Toggle
  \/ \E value \in (IF TravelAndTasks THEN {"open", "cancelled", "completed"} ELSE {"open", "cancelled"}): Status(value)
  \/ \E display \in Displays, kind \in Sources, dismiss \in BOOLEAN:
       Act(display, kind, dismiss)

Spec == Init /\ [][Next]_State
====
