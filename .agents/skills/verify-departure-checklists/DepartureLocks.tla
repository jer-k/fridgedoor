-------------------------- MODULE DepartureLocks -----------------------------
EXTENDS Naturals, Sequences, FiniteSets
CONSTANT Broken
VARIABLES jobs, step, late, sampled, accepted
vars == <<jobs, step, late, sampled, accepted>>
Workers == {1, 2}
Kinds == {"link", "complete", "travel", "replace", "feed", "delete-event",
          "edit-task", "delete-task", "remove-member"}
Path(job) ==
  CASE job = "link" ->
    IF Broken = "checklist-first" THEN <<"event", "checklist", "task", "member", "zone">>
    ELSE <<"event", "task", "member", "zone", "checklist">>
  [] job = "complete" -> <<"reward", "event", "task", "member", "zone">>
  [] job = "travel" -> <<"event", "travel">>
  [] job = "replace" -> <<"calendar", "event">>
  [] job \in {"feed", "delete-event"} -> <<"calendar", "event", "travel", "checklist">>
  [] job = "edit-task" -> <<"reward", "task", "member">>
  [] job = "delete-task" -> <<"reward", "task", "checklist">>
  [] job = "remove-member" -> <<"reward", "member", "checklist">>

Init ==
  /\ jobs \in [Workers -> Kinds]
  /\ step = [w \in Workers |-> 0]
  /\ late = FALSE
  /\ sampled = [w \in Workers |-> FALSE]
  /\ accepted = [w \in Workers |-> FALSE]

Done(w) == step[w] > Len(Path(jobs[w]))
Held(w) == IF Done(w) THEN {} ELSE {Path(jobs[w])[i] : i \in 1..step[w]}
Ready(w) == step[w] = Len(Path(jobs[w]))
CanLock(w) ==
  /\ step[w] < Len(Path(jobs[w]))
  /\ \A other \in Workers \ {w} : Path(jobs[w])[step[w] + 1] \notin Held(other)
ChecksClock(w) == jobs[w] \in {"link", "complete"}

Acquire(w) ==
  /\ CanLock(w)
  /\ step' = [step EXCEPT ![w] = @ + 1]
  /\ sampled' = IF ChecksClock(w) /\ step[w] = 0 THEN [sampled EXCEPT ![w] = late] ELSE sampled
  /\ UNCHANGED <<jobs, late, accepted>>

Finish(w) ==
  /\ Ready(w)
  /\ step' = [step EXCEPT ![w] = @ + 1]
  /\ accepted' = [accepted EXCEPT ![w] =
       ChecksClock(w) /\ late /\ ~(IF Broken = "early-clock" THEN sampled[w] ELSE late)]
  /\ UNCHANGED <<jobs, late, sampled>>

Depart ==
  /\ late' = TRUE
  /\ UNCHANGED <<jobs, step, sampled, accepted>>

Next ==
  \/ Depart
  \/ \E w \in Workers : Acquire(w) \/ Finish(w)

NoLockCycle == (\A w \in Workers : Done(w)) \/ (\E w \in Workers : Ready(w) \/ CanLock(w))
ClockAfterLocks == \A w \in Workers : ~accepted[w]
=============================================================================
