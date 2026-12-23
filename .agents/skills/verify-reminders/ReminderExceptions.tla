---- MODULE ReminderExceptions ----
EXTENDS TLC

CONSTANT Broken

Kinds == {"event", "departure", "chore"}
Operations == {"read", "act"}
VARIABLE observed
vars == <<observed>>

Init == observed = [operation |-> "none", kind |-> "event", enabled |-> FALSE,
                    quiet |-> FALSE, byType |-> FALSE, byEvent |-> FALSE, accepted |-> FALSE,
                    scheduled |-> FALSE, wakeOnly |-> FALSE]

Exception(operation, kind, byType, byEvent, scheduled) ==
    \/ byType /\ (scheduled \/ Broken = "allow-unscheduled") /\
         ((operation = "read" /\ Broken # "read-type") \/
          (operation = "act" /\ Broken # "act-type"))
    \/ byEvent /\ kind # "chore" /\ ((operation = "read" /\ Broken # "read-event") \/
                                     (operation = "act" /\ Broken # "act-event"))

Check(operation, kind, enabled, quiet, byType, byEvent, scheduled, wakeOnly) ==
    observed' = [operation |-> operation, kind |-> kind, enabled |-> enabled,
                 quiet |-> quiet, byType |-> byType, byEvent |-> byEvent,
                 scheduled |-> scheduled, wakeOnly |-> wakeOnly,
                 accepted |-> (enabled \/ Broken = "allow-disabled") /\
                   ((~quiet /\ ~wakeOnly) \/ Exception(operation, kind, byType, byEvent, scheduled) \/
                    (quiet /\ Broken = "allow-quiet")) /\
                   (quiet \/ wakeOnly \/ Broken # "suppress-awake")]

Next == \E operation \in Operations, kind \in Kinds,
           enabled, quiet, byType, byEvent, scheduled, wakeOnly \in BOOLEAN :
          (~quiet \/ scheduled) /\ (~wakeOnly \/ (operation = "read" /\ ~quiet)) /\
          Check(operation, kind, enabled, quiet, byType, byEvent, scheduled, wakeOnly)

TypeException(operation) ==
    (observed.operation = operation /\ observed.enabled /\ observed.quiet /\ observed.byType /\
     (~observed.byEvent \/ observed.kind = "chore")) => observed.accepted

EventException(operation) ==
    (observed.operation = operation /\ observed.enabled /\ observed.quiet /\
     ~observed.byType /\ observed.byEvent /\ observed.kind # "chore") => observed.accepted

ReadType == TypeException("read")
ReadEvent == EventException("read")
ActType == TypeException("act")
ActEvent == EventException("act")

QuietGate ==
    (observed.operation \in Operations /\ observed.enabled /\ observed.quiet /\
     ~observed.byType /\ (~observed.byEvent \/ observed.kind = "chore")) => ~observed.accepted

DisabledGate ==
    (observed.operation \in Operations /\ ~observed.enabled) => ~observed.accepted

AwakeGate ==
    (observed.operation \in Operations /\ observed.enabled /\ ~observed.quiet /\
     ~observed.wakeOnly) => observed.accepted

TypeNeedsSchedule ==
    (observed.wakeOnly /\ observed.enabled /\ ~observed.scheduled /\
     (~observed.byEvent \/ observed.kind = "chore")) => ~observed.accepted

Spec == Init /\ [][Next]_vars
====
