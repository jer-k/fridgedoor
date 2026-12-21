---- MODULE SyncScheduler ----
\* Calendar feed poll reservations, retry deadlines and Cloudflare alarm recalculation.
\* See SKILL.md for the runtime boundaries and the coverage record.
EXTENDS Integers, FiniteSets

CONSTANTS Runtime, Cap, QueryFault, Workload, Legacy
VARIABLES timer, attempts, retries, scan, remaining, candidates, queued, active, releasing, fault,
          edited, alarmStep, writes, gate, overtaken, alarm, blind, violation

vars == <<timer, attempts, retries, scan, remaining, candidates, queued, active, releasing, fault,
          edited, alarmStep, writes, gate, overtaken, alarm, blind, violation>>

Ids == {"a", "b", "c"}
Sources == 1..2
IdsOf(source) == IF source = 1 THEN {"a", "b"} ELSE {"c"}
Busy == queued \cup active \cup releasing
Rank == [a |-> 1, b |-> 2, c |-> 3]
None == 3
NoRetry == -(2 * Cardinality(Ids) + 1)
EmptyCandidates == [id \in Ids |-> None]
Captured == {id \in Ids : candidates[id] /= None}
Soon == 1
Retry == 2
Writers == {"edit", "step"}
IdleGate == [owner |-> "idle", phase |-> "idle", at |-> None, blind |-> FALSE]
Worker == Runtime = "Cloudflare"
Min(a, b) == IF a < b THEN a ELSE b
Max(a, b) == IF a > b THEN a ELSE b
AgeAlarm(t) == IF t = None \/ t = 0 THEN t ELSE t - 1
\* Rank overdue deadlines together. Equal timestamps stay equal and each distinct
\* older timestamp stays strictly earlier than every newer one across clock ticks.
Overdue == {t \in ({attempts[id] : id \in Ids} \cup {retries[id] : id \in Ids}) :
              NoRetry < t /\ t <= 0}
AgeDeadline(t) ==
  IF t = None \/ t = NoRetry THEN t
  ELSE IF t > 0 THEN t - 1
  ELSE -Cardinality({other \in Overdue : t <= other})
Due(id) == attempts[id] <= 0
Effective(id) == Max(attempts[id], retries[id])
Rows(source, limit) ==
  {id \in IdsOf(source) : attempts[id] /= None /\
    Cardinality({other \in IdsOf(source) : attempts[other] < attempts[id] \/
                (attempts[other] = attempts[id] /\ Rank[other] < Rank[id])}) < limit}
ReadLimit(source, limit) ==
  limit + (IF Legacy = "truncate" THEN 0 ELSE Cardinality({id \in IdsOf(source) : retries[id] /= NoRetry}))
Earliest(ids) == CHOOSE t \in 0..None :
  /\ \A id \in ids : t <= Max(0, Effective(id))
  /\ (t = None \/ \E id \in ids : t = Max(0, Effective(id)))

Init ==
  /\ timer = ~Worker
  /\ attempts = [id \in Ids |-> IF Workload = "idle" \/ (Workload = "fault" /\ id = "b") THEN None ELSE 0]
  /\ retries = [id \in Ids |-> NoRetry]
  /\ scan = 0 /\ remaining = 0 /\ candidates = EmptyCandidates /\ queued = {} /\ active = {} /\ releasing = {}
  /\ fault = QueryFault /\ edited = FALSE
  /\ alarmStep = FALSE
  /\ alarm \in (IF Worker /\ Workload = "idle" THEN {None, 0} ELSE {None})
  /\ writes = IF Worker /\ alarm = None THEN {"edit"} ELSE {}
  /\ gate = IdleGate /\ overtaken = IdleGate /\ blind = FALSE /\ violation = "none"

\* An elapsed dispatch interval (Node) or a delivered Durable Object alarm.
Wake ==
  /\ scan = 0 /\ ~alarmStep
  /\ IF Worker THEN alarm = 0 ELSE timer
  /\ remaining' = IF Legacy = "cap" THEN Cardinality(Ids) ELSE Cap - Cardinality(Busy)
  /\ scan' = IF remaining' > 0 THEN 1 ELSE 0
  /\ alarmStep' = Worker /\ timer' = FALSE
  /\ alarm' = IF Worker THEN None ELSE alarm
  /\ UNCHANGED <<attempts, retries, candidates, queued, active, releasing, fault, edited,
                 writes, gate, overtaken, blind, violation>>

\* Read each source separately. Capture effective timestamps before merging the due prefixes.
AfterRead(source) ==
  IF Legacy = "source" THEN source + 3
  ELSE IF source = 1 /\ Legacy /= "skip" THEN 2 ELSE 3

ReadSchedule(source) ==
  /\ scan = source
  /\ LET limit == ReadLimit(source, remaining + Cardinality(Busy))
         due == {id \in Rows(source, limit) : Effective(id) <= 0} IN
     /\ candidates' = [id \in Ids |-> IF id \in due THEN Effective(id) ELSE candidates[id]]
     /\ scan' = AfterRead(source)
  /\ UNCHANGED <<timer, attempts, retries, remaining, queued, active, releasing, fault, edited,
                 alarmStep, writes, gate, overtaken, alarm, blind, violation>>

\* The schedule wrapper returns null on a typed error; pollDue skips this source.
SkipSchedule ==
  /\ scan = 1 /\ fault = "query"
  /\ scan' = AfterRead(1) /\ fault' = "none"
  /\ UNCHANGED <<timer, attempts, retries, remaining, candidates, queued, active, releasing, edited,
                 alarmStep, writes, gate, overtaken, alarm, blind, violation>>

\* Unexpected schedule defect aborts the step before it can enumerate the source.
StepDefect ==
  /\ Worker /\ scan = 1 /\ fault = "step"
  /\ scan' = 0 /\ remaining' = 0 /\ fault' = "none"
  /\ UNCHANGED <<timer, attempts, retries, candidates, queued, active, releasing, edited,
                 alarmStep, writes, gate, overtaken, alarm, blind, violation>>

Earlier(id, other) ==
  candidates[id] < candidates[other] \/ (candidates[id] = candidates[other] /\ Rank[id] < Rank[other])
Eligible(id) == id \notin Busy /\ retries[id] <= 0
HasRoom == remaining > 0 /\ (Cardinality(Busy) < Cap \/ Legacy = "cap")

\* Visit captured rows in order, then check the live retry and reservation before forking.
Admit(id) ==
  /\ scan \in 3..5 /\ id \in Captured /\ HasRoom
  /\ \A other \in Captured :
       IF Legacy = "order" THEN ~Earlier(id, other) ELSE ~Earlier(other, id)
  /\ candidates' = [candidates EXCEPT ![id] = None]
  /\ LET eligible == (id \notin Busy \/ Legacy = "duplicate")
                      /\ (retries[id] <= 0 \/ Legacy = "retry") IN
     /\ queued' = IF eligible THEN queued \cup {id} ELSE queued
     /\ remaining' = IF eligible THEN remaining - 1 ELSE remaining
     /\ violation' = IF eligible /\ (\E other \in Captured : Eligible(other) /\ Earlier(other, id))
                       THEN "order" ELSE violation
  /\ UNCHANGED <<timer, attempts, retries, scan, active, releasing, fault, edited,
                 alarmStep, writes, gate, overtaken, alarm, blind>>

\* The merged scan returns after one window. Legacy visits source 2 only if source 1 leaves room.
AdvanceScan ==
  /\ scan \in 3..5 /\ (Captured = {} \/ ~HasRoom)
  /\ scan' = IF scan = 4 /\ HasRoom THEN 2 ELSE 0
  /\ remaining' = IF scan' = 0 THEN 0 ELSE remaining
  /\ candidates' = EmptyCandidates
  /\ UNCHANGED <<timer, attempts, retries, queued, active, releasing, fault, edited,
                 alarmStep, writes, gate, overtaken, alarm, blind, violation>>

\* The admitted fiber acquires withPermit and re-reads the row in the source's poll.
StartPoll(id) ==
  /\ id \in queued /\ (id \notin active \/ Legacy = "duplicate")
  /\ queued' = queued \ {id}
  /\ LET fetch == Due(id) \/ Legacy = "recheck" IN
     /\ active' = IF fetch THEN active \cup {id} ELSE active
     /\ releasing' = IF fetch THEN releasing ELSE releasing \cup {id}
     /\ retries' = IF fetch THEN retries ELSE [retries EXCEPT ![id] = NoRetry]
     /\ violation' =
          IF fetch /\ id \in active THEN "duplicate"
          ELSE IF fetch /\ ~Due(id) THEN "stale"
          ELSE IF fetch /\ retries[id] > 0 THEN "retry"
          ELSE violation
  /\ UNCHANGED <<timer, attempts, scan, remaining, candidates, fault, edited,
                 alarmStep, writes, gate, overtaken, alarm, blind>>

\* Source poll writes nextAttempt on success. Failure escaping the source sets its
\* retry deadline before the reservation can be released.
FinishPoll(id, failed) ==
  /\ id \in active
  /\ active' = active \ {id}
  /\ releasing' = releasing \cup {id}
  /\ attempts' = IF failed THEN attempts ELSE [attempts EXCEPT ![id] = Soon]
  /\ retries' = [retries EXCEPT ![id] = IF failed THEN (IF Legacy = "type" THEN None ELSE Retry) ELSE NoRetry]
  /\ UNCHANGED <<timer, scan, remaining, candidates, queued, fault, edited,
                 alarmStep, writes, gate, overtaken, alarm, blind, violation>>

\* The poll fiber's ensuring removes the reservation from the shared polling set.
ReleasePoll(id) ==
  /\ id \in releasing /\ releasing' = releasing \ {id}
  /\ UNCHANGED <<timer, attempts, retries, scan, remaining, candidates, queued, active,
                 fault, edited, alarmStep, writes, gate, overtaken, alarm, blind, violation>>

\* Save or calendar removal commits under withPermit, then requests reschedule.
Edit(id, next) ==
  /\ ~edited /\ id \notin active /\ next /= attempts[id]
  /\ next \in (IF Workload = "idle" THEN {0} ELSE {Soon, None})
  /\ Workload /= "fault" \/ id /= "b"
  /\ attempts' = [attempts EXCEPT ![id] = next] /\ edited' = TRUE
  /\ writes' = IF Worker THEN writes \cup {"edit"} ELSE writes
  /\ UNCHANGED <<timer, retries, scan, remaining, candidates, queued, active, releasing, fault,
                 alarmStep, gate, overtaken, alarm, blind, violation>>

\* runStep joins its polls; runAlarm's ensuring requests another alarm calculation.
CompleteStep ==
  /\ alarmStep /\ scan = 0 /\ Busy = {} /\ "step" \notin writes /\ gate.owner /= "step"
  /\ writes' = IF Legacy = "finally" /\ QueryFault = "step" /\ fault = "none"
               THEN writes ELSE writes \cup {"step"}
  /\ alarmStep' = ("step" \in writes')
  /\ UNCHANGED <<timer, attempts, retries, scan, remaining, candidates, queued, active, releasing,
                 fault, edited, gate, overtaken, alarm, blind, violation>>

\* alarmDriver acquires its gate before calling nextDue.
TakeGate(owner) ==
  /\ owner \in writes
  /\ gate = IdleGate \/ (Legacy = "gate" /\ gate.owner = "step" /\ gate.phase = "write" /\ overtaken = IdleGate)
  /\ overtaken' = IF gate = IdleGate THEN overtaken ELSE gate
  /\ gate' = [IdleGate EXCEPT !.owner = owner, !.phase = "first"]
  /\ writes' = writes \ {owner}
  /\ UNCHANGED <<timer, attempts, retries, scan, remaining, candidates, queued, active, releasing,
                 fault, edited, alarmStep, alarm, blind, violation>>

\* nextDue reads a source, folding its earliest retry-adjusted attempt into the minimum.
\* The typed error supplies a retry deadline for that source; a defect aborts nextDue.
ReadAlarm(source, outcome) ==
  /\ gate.phase = IF source = 1 THEN "first" ELSE "second"
  /\ outcome = "ok" \/ (source = 1 /\ outcome = fault /\ fault \in {"query", "defect"})
  /\ LET at == IF outcome = "ok" THEN Earliest(Rows(source, ReadLimit(source, 1)))
               ELSE IF Legacy = "query" THEN None ELSE Retry
     IN gate' = [gate EXCEPT !.at = Min(@, at),
                             !.phase = IF source = 1 /\ outcome /= "defect" THEN "second" ELSE "write",
                             !.blind = @ \/ outcome /= "ok"]
  /\ fault' = IF outcome = "ok" THEN fault ELSE "none"
  /\ UNCHANGED <<timer, attempts, retries, scan, remaining, candidates, queued, active, releasing,
                 edited, alarmStep, writes, overtaken, alarm, blind, violation>>

\* alarmDriver programs or deletes the alarm before releasing the gate.
WriteAlarm ==
  /\ gate.phase = "write"
  /\ alarm' = IF gate.at = 0 THEN Soon ELSE gate.at
  /\ blind' = gate.blind /\ gate' = IdleGate
  /\ alarmStep' = (alarmStep /\ gate.owner /= "step")
  /\ UNCHANGED <<timer, attempts, retries, scan, remaining, candidates, queued, active, releasing,
                 fault, edited, writes, overtaken, violation>>

\* Without the gate, an older storage write may land after the edit's write.
WriteOvertaken ==
  /\ overtaken /= IdleGate /\ gate = IdleGate /\ writes = {}
  /\ alarm' = IF overtaken.at = 0 THEN Soon ELSE overtaken.at
  /\ blind' = overtaken.blind /\ overtaken' = IdleGate
  /\ alarmStep' = (alarmStep /\ overtaken.owner /= "step")
  /\ UNCHANGED <<timer, attempts, retries, scan, remaining, candidates, queued, active, releasing,
                 fault, edited, writes, gate, violation>>

\* A Node scan finishes before its next spaced timer becomes ready.
\* Abstract time elapses between dispatch scans. Pending alarm drafts retain their absolute
\* deadline (represented by a relative time that ages with the clock).
Tick ==
  /\ scan = 0
  /\ timer' = ~Worker
  /\ attempts' = [id \in Ids |-> AgeDeadline(attempts[id])]
  /\ retries' = [id \in Ids |-> AgeDeadline(retries[id])]
  /\ alarm' = AgeAlarm(alarm)
  /\ gate' = IF gate = IdleGate THEN gate ELSE [gate EXCEPT !.at = AgeAlarm(@)]
  /\ overtaken' = IF overtaken = IdleGate THEN overtaken ELSE [overtaken EXCEPT !.at = AgeAlarm(@)]
  /\ UNCHANGED <<scan, remaining, candidates, queued, active, releasing, fault, edited,
                 alarmStep, writes, blind, violation>>

Next ==
  \/ Wake
  \/ (\E source \in Sources : ReadSchedule(source)) \/ SkipSchedule \/ StepDefect \/ AdvanceScan
  \/ \E id \in Ids : Admit(id) \/ StartPoll(id) \/ ReleasePoll(id) \/ (\E failed \in BOOLEAN : FinishPoll(id, failed))
  \/ \E id \in Ids, next \in {0, Soon, None} : Edit(id, next)
  \/ CompleteStep \/ WriteAlarm \/ WriteOvertaken
  \/ \E owner \in Writers : TakeGate(owner)
  \/ \E source \in Sources, outcome \in {"ok", "query", "defect"} : ReadAlarm(source, outcome)
  \/ Tick

ScanProgress == (\E source \in Sources : ReadSchedule(source)) \/ SkipSchedule \/ StepDefect \/ AdvanceScan \/ (\E id \in Ids : Admit(id))
ReadProgress == \E source \in Sources, outcome \in {"ok", "query", "defect"} : ReadAlarm(source, outcome)

Spec == Init /\ [][Next]_vars
        /\ WF_vars(Tick) /\ WF_vars(Wake) /\ WF_vars(ScanProgress)
        /\ WF_vars(CompleteStep) /\ WF_vars(ReadProgress) /\ WF_vars(WriteAlarm)
        /\ \A owner \in Writers : WF_vars(TakeGate(owner))
        /\ \A id \in Ids : WF_vars(StartPoll(id)) /\ WF_vars(ReleasePoll(id)) /\ WF_vars(\E failed \in BOOLEAN : FinishPoll(id, failed))

TypeOK ==
  /\ timer \in BOOLEAN /\ attempts \in [Ids -> (NoRetry + 1)..None] /\ retries \in [Ids -> NoRetry..Retry]
  /\ scan \in 0..5 /\ remaining \in 0..Cap
  /\ candidates \in [Ids -> ((NoRetry + 1)..0 \cup {None})]
  /\ queued \subseteq Ids /\ active \subseteq Ids /\ releasing \subseteq Ids
  /\ queued \cap active = {} /\ (queued \cup active) \cap releasing = {}
  /\ fault \in {"none", "step", "query", "defect"}
  /\ edited \in BOOLEAN /\ alarmStep \in BOOLEAN /\ blind \in BOOLEAN
  /\ writes \subseteq Writers /\ alarm \in 0..None
  /\ {gate, overtaken} \subseteq [owner : Writers \cup {"idle"}, phase : {"idle", "first", "second", "write"},
                at : 0..None, blind : BOOLEAN]
  /\ violation \in {"none", "duplicate", "stale", "retry", "order"}

OnePollPerCalendar == violation /= "duplicate"
BoundedConcurrency == Cardinality(Busy) <= Cap
RechecksDue == violation /= "stale"
HonorsRetry == violation /= "retry"
OldestEligibleFirst == violation /= "order"
AlarmCovered ==
  Worker /\ Earliest(Ids) /= None /\ ~alarmStep /\ writes = {} /\ gate = IdleGate /\ overtaken = IdleGate
  => alarm <= (IF blind THEN Retry ELSE Max(Soon, Earliest(Ids)))

QueryFailureWakes ==
  Worker /\ blind /\ ~alarmStep /\ writes = {} /\ gate = IdleGate /\ overtaken = IdleGate
  => alarm <= Retry

EventuallyPolled ==
  \A id \in Ids : Due(id) ~> (attempts[id] = None \/ id \in active)
====
