---- MODULE TaskCompletions ----
EXTENDS Integers, FiniteSets

CONSTANTS Cycling, Personal, Ops, LegacyWrites, EditVersions, AwardStars, Broken
VARIABLES rows, current, day, requests, applied, taskVersion, actors,
          legacy, changes, outcome, violations

vars == <<rows, current, day, requests, applied, taskVersion, actors,
          legacy, changes, outcome, violations>>

Members == 1..2
Slots == IF Cycling THEN Members ELSE {1}
Dates == IF Cycling THEN 1..3 ELSE {1}
Key(date, slot) == (date - 1) * Cardinality(Slots) + slot
Keys == 1..(Cardinality(Dates) * Cardinality(Slots))
CycleKeys(date) == {Key(date, slot) : slot \in Slots}
Statuses == {"pending", "done", "skipped"}
EmptyRow == [status |-> "pending", actor |-> 0, revision |-> 0, receipt |-> 0,
             day |-> -1, finisher |-> FALSE, credit |-> "none"]
NoRequest == [date |-> 0, slot |-> 0, actor |-> 0, status |-> "pending",
              taskVersion |-> 0, slotVersion |-> 0, actorVersion |-> 0]

Max(a, b) == IF a > b THEN a ELSE b
HasActivity(r, date) == \E slot \in Slots : r[Key(date, slot)].status /= "pending"
AllFinished(r, date) == \A slot \in Slots : r[Key(date, slot)].status /= "pending"
Latest(r) == CHOOSE date \in Dates :
  /\ date = 1 \/ HasActivity(r, date)
  /\ \A later \in Dates : later > date => ~HasActivity(r, later)

\* occurrences.currentCycle, using the finisher preserved by TaskStore.
Current(r) ==
  LET latest == Latest(r)
      finish == {slot \in Slots : r[Key(latest, slot)].finisher} IN
  IF ~Cycling THEN 1
  ELSE IF Broken = "partial" /\ HasActivity(r, latest) /\ finish = {} THEN latest + 1
  ELSE IF finish = {} THEN latest
  ELSE LET localFinish == r[Key(latest, CHOOSE slot \in finish : TRUE)].day IN
       IF Broken = "schedule" THEN latest + 1
       ELSE IF Broken = "floor" THEN localFinish + 1
       ELSE Max(latest + 1, localFinish + 1)

\* Initial migrated SQL state after fixture task and members are created.
Init ==
  /\ rows = [key \in Keys |-> EmptyRow] /\ current = 1 /\ day = 0
  /\ requests = [op \in 1..Ops |-> NoRequest] /\ applied = {}
  /\ taskVersion = 0 /\ actors = [actor \in 0..2 |-> 0]
  /\ legacy = 0 /\ changes = 0 /\ outcome = "none" /\ violations = {}

ActorChoices(slot) == IF Personal THEN {slot} ELSE 0..2

\* TaskStore.occurrences or routine plus MemberStore.list: a client retains one immutable request.
Observe(op, date, slot, actor, status) ==
  /\ requests[op] = NoRequest
  /\ (IF op = 1 THEN TRUE ELSE requests[op - 1] /= NoRequest)
  /\ date = current \/ HasActivity(rows, date)
  /\ requests' = [requests EXCEPT ![op] =
      [date |-> date, slot |-> slot, actor |-> actor, status |-> status,
       taskVersion |-> taskVersion, slotVersion |-> rows[Key(date, slot)].revision,
       actorVersion |-> actors[actor]]]
  /\ UNCHANGED <<rows, current, day, applied, taskVersion, actors, legacy,
                 changes, outcome, violations>>

\* TaskStore.updateTask via versionedTable.update.
EditTask ==
  /\ EditVersions /\ taskVersion = 0 /\ actors[1] + actors[2] = 0
  /\ taskVersion' = taskVersion + 1 /\ changes' = changes + 1
  /\ UNCHANGED <<rows, current, day, requests, applied, actors, legacy,
                 outcome, violations>>

\* MemberStore.update invalidates a named actor's captured version.
EditActor(actor) ==
  /\ EditVersions /\ taskVersion = 0 /\ actors[1] + actors[2] = 0
  /\ actors' = [actors EXCEPT ![actor] = @ + 1] /\ changes' = changes + 1
  /\ UNCHANGED <<rows, current, day, requests, applied, taskVersion, legacy,
                 outcome, violations>>

\* TaskStore.applyCompletion samples Clock and converts it to the completing board's local day.
AdvanceDay ==
  /\ Cycling /\ day < 2 /\ day' = day + 1
  /\ UNCHANGED <<rows, current, requests, applied, taskVersion, actors, legacy,
                 changes, outcome, violations>>

\* TaskStore.setRecognition stars one live personal completion.
Star(date, slot) ==
  /\ AwardStars /\ rows[Key(date, slot)].credit = "earned"
  /\ rows' = [rows EXCEPT ![Key(date, slot)].credit = "starred"]
  /\ changes' = changes + 1
  /\ UNCHANGED <<current, day, requests, applied, taskVersion, actors, legacy,
                 outcome, violations>>

\* TaskStore.applyCompletion: same status and credit is a no-op; undo of an absent row is too.
Transition(old, actor, status) ==
  old.status /= status \/ (status /= "pending" /\ old.actor /= actor)

\* TaskStore.applyCompletion and slotRevisions.set. A guarded no-op records a fresh receipt.
Write(r, date, slot, actor, status, op) ==
  LET key == Key(date, slot)
      old == r[key]
      changed == Transition(old, actor, status)
      revision == IF Broken = "type" THEN -1 ELSE old.revision + 1
      credited == IF Personal /\ status = "done" THEN "earned" ELSE "none"
      revised == IF changed \/ op /= 0
                 THEN [old EXCEPT !.revision = revision,
                       !.receipt = IF op = 0 /\ Broken = "receipt" THEN @ ELSE op]
                 ELSE old
      nextRows == [r EXCEPT ![key] =
                    IF changed THEN [revised EXCEPT !.status = status,
                         !.actor = IF status = "pending" THEN 0 ELSE actor,
                         !.day = IF status = "pending" THEN -1 ELSE day,
                         !.credit = credited]
                    ELSE revised] IN
  IF ~Cycling \/ ~changed THEN nextRows
  ELSE IF status = "pending"
       THEN [k \in Keys |-> IF k \in CycleKeys(date)
                            THEN [nextRows[k] EXCEPT !.finisher = FALSE] ELSE nextRows[k]]
  ELSE IF AllFinished(nextRows, date)
       THEN [nextRows EXCEPT ![key].finisher = TRUE]
       ELSE nextRows

\* TaskStore.applyCompletion and occurrences.validCompletionKey.
\* Legacy requests keep the same-payload no-op exception for historical slots.
\* Exact guarded retries are resolved before this check.
CycleError(date, slot, actor, status, guarded) ==
  IF ~Cycling THEN "none"
  ELSE LET old == rows[Key(date, slot)]
           repeats == ~Transition(old, actor, status)
           checksDate == old.status = "pending" \/
                         (status /= "pending" /\ (~repeats \/ (guarded /\ Broken /= "old-cycle"))) IN
       IF checksDate /\ date /= current
       THEN IF guarded THEN "conflict" ELSE "invalid"
       ELSE IF status = "pending" /\ Broken /= "undo-cycle" /\ date < Latest(rows)
       THEN "conflict"
       ELSE "none"

\* TaskStore.checkCompletionGuard runs in the same rewardTransaction as the write.
\* Suppress a response at the client by keeping the captured request; Deliver can resend it.
\* amended represents the same operation ID reused with a different payload.
Deliver(op, amended) ==
  /\ requests[op] /= NoRequest
  /\ LET request == requests[op]
         key == Key(request.date, request.slot)
         row == rows[key]
         sameId == row.receipt = op
         status == IF ~amended THEN request.status
                   ELSE IF request.status = "done" THEN "skipped" ELSE "done"
         taskStale == request.taskVersion /= taskVersion
         actorStale == request.actorVersion /= actors[request.actor]
         slotStale == request.slotVersion /= row.revision
         invalid == (sameId /\ Broken = "reject-retry") \/
                    (taskStale /\ Broken /= "task-version") \/
                    (actorStale /\ Broken /= "actor-version") \/
                    (sameId /\ amended /\ Broken /= "signature") \/
                    (~sameId /\ slotStale /\ Broken /= "slot-version")
         replay == ~invalid /\ sameId /\ Broken /= "retry"
         cycleError == CycleError(request.date, request.slot, request.actor, status, TRUE)
         error == IF invalid THEN "conflict" ELSE IF replay THEN "none" ELSE cycleError
         writes == error = "none" /\ ~replay
         nextRows == IF writes \/ (error /= "none" /\ Broken = "rejection")
                     THEN Write(rows, request.date, request.slot, request.actor, status, op)
                     ELSE rows
         nextChanges == changes + IF nextRows /= rows THEN 1 ELSE 0 IN
     /\ ~amended \/ sameId
     /\ rows' = nextRows /\ current' = Current(nextRows)
     /\ outcome' = IF error = "none" THEN "ok" ELSE error
     /\ changes' = nextChanges
     /\ applied' = IF writes THEN applied \cup {op} ELSE applied
     /\ violations' = violations
       \cup (IF writes /\ op \in applied THEN {"twice"} ELSE {})
       \cup (IF error = "none" /\ (taskStale \/ actorStale \/ (~replay /\ slotStale))
             THEN {"stale"} ELSE {})
       \cup (IF replay /\ request.slotVersion + 1 /= row.revision THEN {"expired"} ELSE {})
       \cup (IF sameId /\ ~amended /\ ~taskStale /\ ~actorStale /\
                request.slotVersion + 1 = row.revision /\
                (error /= "none" \/ nextRows /= rows \/ nextChanges /= changes)
             THEN {"bad-retry"} ELSE {})
       \cup (IF error /= "none" /\ (nextRows /= rows \/ nextChanges /= changes)
             THEN {"rejected"} ELSE {})
       \cup (IF error = "none" /\ sameId /\ amended THEN {"payload"} ELSE {})
       \cup (IF writes /\ Cycling /\ status /= "pending" /\ request.date /= current
             THEN {"old-cycle"} ELSE {})
       \cup (IF writes /\ Cycling /\ status = "pending" /\ request.date < Latest(rows)
             THEN {"old-undo"} ELSE {})
  /\ UNCHANGED <<day, requests, taskVersion, actors, legacy>>

\* TaskStore.complete/undo without a guard, or applyPreparationCompletion after its own checks.
Legacy(date, slot, actor, status, source) ==
  /\ legacy < LegacyWrites
  /\ IF Cycling
     THEN source = "ordinary" /\ date = current /\ status = "done"
     ELSE \/ source = "ordinary"
          \/ Personal /\ source = "routine"
          \/ Personal /\ source = "preparation" /\ status /= "skipped" /\
             Transition(rows[Key(date, slot)], actor, status)
  /\ LET error == CycleError(date, slot, actor, status, FALSE)
         nextRows == IF error = "none" THEN Write(rows, date, slot, actor, status, 0) ELSE rows IN
     /\ rows' = nextRows /\ current' = Current(nextRows)
     /\ outcome' = IF error = "none" THEN "ok" ELSE error
     /\ changes' = changes + IF nextRows /= rows THEN 1 ELSE 0
     /\ violations' = violations \cup
        (IF error = "none" /\ Cycling /\ status = "pending" /\ date < Latest(rows)
         THEN {"old-undo"} ELSE {})
  /\ legacy' = legacy + 1
  /\ UNCHANGED <<day, requests, applied, taskVersion, actors>>

Next ==
  \/ \E op \in 1..Ops, date \in Dates, slot \in Slots :
     \E actor \in ActorChoices(slot), status \in Statuses : Observe(op, date, slot, actor, status)
  \/ EditTask \/ \E actor \in Members : EditActor(actor)
  \/ AdvanceDay
  \/ \E date \in Dates, slot \in Slots : Star(date, slot)
  \/ \E op \in 1..Ops, amended \in BOOLEAN : Deliver(op, amended)
  \/ \E date \in Dates, slot \in Slots :
     \E actor \in ActorChoices(slot), status \in Statuses, source \in {"ordinary", "routine", "preparation"} :
       Legacy(date, slot, actor, status, source)

Spec == Init /\ [][Next]_vars

TypeOK ==
  /\ \A key \in Keys :
     /\ rows[key].status \in Statuses
     /\ rows[key].revision \in Nat
     /\ rows[key].receipt \in 0..Ops
     /\ rows[key].credit \in {"none", "earned", "starred"}
     /\ rows[key].day \in -1..2
     /\ rows[key].finisher \in BOOLEAN
     /\ rows[key].actor \in 0..2
  /\ outcome \in {"none", "ok", "conflict", "invalid"}
  /\ current \in 1..4 /\ day \in 0..2 /\ legacy \in 0..LegacyWrites
  /\ applied \subseteq 1..Ops /\ taskVersion \in 0..1 /\ changes \in Nat
  /\ actors \in [0..2 -> 0..1] /\ actors[0] = 0

ExactlyOnce == "twice" \notin violations
NoStaleWrite == "stale" \notin violations
RetriesExpire == "expired" \notin violations
LatestRetryReturnsSuccess == "bad-retry" \notin violations
RejectionsAreAtomic == "rejected" \notin violations
RetryBindsPayload == "payload" \notin violations
RejectsOldCycleCompletion == "old-cycle" \notin violations
RejectsUndoWithLaterActivity == "old-undo" \notin violations

\* Check advancement independently of Current's finisher-marker test.
AdvancesAfterAllSlots ==
  /\ Cycling => (current > Latest(rows) <=> AllFinished(rows, Latest(rows)))

\* In this workload there is one board zone, so the latest local day is the finish day.
NextDueDate ==
  LET latest == Latest(rows)
      finishDays == {rows[Key(latest, slot)].day : slot \in Slots} IN
  (Cycling /\ AllFinished(rows, latest)) =>
    /\ current >= latest + 1
    /\ \A finish \in finishDays : current >= finish + 1
    /\ current = latest + 1 \/ \E finish \in finishDays : current = finish + 1
====
