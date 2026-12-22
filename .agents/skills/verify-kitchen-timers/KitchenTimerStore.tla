---- MODULE KitchenTimerStore ----
EXTENDS Integers, FiniteSets

CONSTANTS Devices, Horizon, Versions, Broken
VARIABLES now, row, requests, changes, outcome, returned, faults, retired, spentVersions

vars == <<now, row, requests, changes, outcome, returned, faults, retired, spentVersions>>
Ops == {"pause", "resume", "cancel", "dismiss"}
Keep == {"running", "paused"}
Terminal == {"cancelled", "dismissed"}
States == Keep \cup Terminal \cup {"absent"}
Results == {"none", "ok", "conflict", "missing"}
Durations == 2..3
Empty == [state |-> "absent", name |-> 0, duration |-> 0, version |-> 0,
          previous |-> 0, deadline |-> 0, frozen |-> 0, ran |-> 0, segment |-> 0]
NoTimer == [state |-> "absent", version |-> 0, remaining |-> 0, deadline |-> 0]
NoRequest == [op |-> "none", version |-> 0, sampled |-> 0]
Target(op) == CASE op = "pause" -> "paused" [] op = "resume" -> "running"
                   [] op = "cancel" -> "cancelled" [] OTHER -> "dismissed"
Effective(r, t) ==
  IF r.state = "running" /\ t >= r.deadline THEN "expired" ELSE r.state
Allowed(op, state) ==
  CASE state = "running" -> op \in {"pause", "cancel"}
    [] state = "paused" -> op \in {"resume", "cancel"}
    [] state = "expired" -> op = "dismiss"
    [] OTHER -> FALSE
View(r, t) ==
  LET state == Effective(r, t)
  IN IF r.state \notin Keep \/ (Broken = "hide-expired" /\ state = "expired") THEN NoTimer
     ELSE [state |-> state, version |-> r.version, deadline |-> r.deadline,
           remaining |-> CASE state = "paused" -> r.frozen
                            [] state = "running" -> r.deadline - t
                            [] OTHER -> 0]

Init ==
  /\ now = 0 /\ row = Empty /\ changes = 0 /\ outcome = "none" /\ returned = NoTimer
  /\ requests = [d \in 1..Devices |-> NoRequest]
  /\ faults = {} /\ retired = FALSE /\ spentVersions = {}

Tick ==
  /\ now < Horizon /\ now' = now + 1
  /\ UNCHANGED <<row, requests, changes, outcome, returned, faults, retired, spentVersions>>

\* Keep the exact request across deliveries, even when the response gets lost.
\* The commit boundary comes later, after the SQLite transaction queue or PG row lock.
Capture(d, op) ==
  /\ row.state \in Keep
  /\ requests' = [requests EXCEPT ![d] = [op |-> op, version |-> row.version, sampled |-> now]]
  /\ UNCHANGED <<now, row, changes, outcome, returned, faults, retired, spentVersions>>

Reply(next, status, expectedRetry) ==
  LET published == changes + (IF Broken = "publish-rejection" /\ status = "conflict" /\ "atomic" \notin faults THEN 1 ELSE 0)
  IN /\ row' = next /\ outcome' = status /\ changes' = published
     /\ returned' = IF status = "ok" THEN View(next, now) ELSE NoTimer
     /\ faults' = faults
          \cup (IF next = row /\ published = changes THEN {} ELSE {"atomic"})
          \cup (IF expectedRetry /\ (status /= "ok" \/ returned' /= View(row, now))
                 THEN {"retry"} ELSE {})
     /\ UNCHANGED <<now, requests, retired, spentVersions>>

Commit(next, op, expected) ==
  /\ row.version < Versions
  /\ row' = next /\ changes' = changes + 1
  /\ outcome' = IF Broken = "response-type" THEN "invalid" ELSE "ok"
  /\ returned' = View(next, now)
  /\ retired' = (retired \/ next.state \in Terminal)
  /\ spentVersions' = IF op = "start" THEN spentVersions ELSE spentVersions \cup {expected}
  /\ faults' = faults
       \cup (IF op /= "start" /\ expected \in spentVersions THEN {"once"} ELSE {})
       \cup (IF op /= "start" /\ ~Allowed(op, Effective(row, now)) THEN {"expiry"} ELSE {})
  /\ UNCHANGED <<now, requests>>

Start(name, duration) ==
  IF row.state = "absent" \/ (Broken = "reuse-id" /\ row.state \in Terminal)
  THEN Commit([Empty EXCEPT !.state = "running", !.name = name,
              !.duration = duration, !.version = row.version + 1,
              !.deadline = now + duration, !.segment = now], "start", 0)
  ELSE IF row.state \in Keep /\ row.name = name /\ row.duration = duration
       THEN Reply(row, IF Broken = "lose-start-retry" THEN "conflict" ELSE "ok", TRUE)
       ELSE Reply(row, "conflict", FALSE)

Transition(q) ==
  LET target == Target(q.op)
      retry == row.previous = q.version /\ row.state = target
      checked == IF Broken = "pre-lock-clock" /\ q.op = "cancel" THEN q.sampled ELSE now
      current == q.version = row.version \/ (Broken = "reuse-version" /\ q.version = row.previous)
      visible == target \in Keep
      remainder == row.deadline - now
      next == [state |-> target, name |-> IF visible THEN row.name ELSE 0,
               duration |-> IF visible THEN row.duration ELSE 0,
               version |-> row.version + 1, previous |-> row.version,
               deadline |-> IF target = "running" THEN now + row.frozen ELSE 0,
               frozen |-> IF target = "paused"
                           THEN remainder + (IF Broken = "extra-time" THEN 1 ELSE 0) ELSE 0,
               ran |-> CASE target = "paused" -> row.ran + now - row.segment
                         [] visible -> row.ran [] OTHER -> 0,
               segment |-> IF target = "running" THEN now ELSE 0]
  IN CASE row.state = "absent" -> Reply(row, "missing", FALSE)
       [] retry -> Reply(row, IF Broken = "lose-action-retry" THEN "conflict" ELSE "ok", TRUE)
       [] current /\ Allowed(q.op, Effective(row, checked)) -> Commit(next, q.op, q.version)
       [] OTHER -> Reply(row, "conflict", FALSE)

Deliver(d) ==
  /\ requests[d].op \in Ops
  /\ Transition(requests[d])

Get ==
  LET listed == View(row, now)
  IN /\ returned' = listed
     /\ outcome' = IF listed = NoTimer THEN "missing" ELSE "ok"
     /\ faults' = faults \cup
          (IF Effective(row, now) = "expired" /\ listed.state /= "expired" THEN {"visibility"} ELSE {})
     /\ UNCHANGED <<now, row, requests, changes, retired, spentVersions>>

Next ==
  \/ Tick \/ Get
  \/ \E name \in 1..2, duration \in Durations : Start(name, duration)
  \/ \E d \in 1..Devices, op \in Ops : Capture(d, op)
  \/ \E d \in 1..Devices : Deliver(d)
Spec == Init /\ [][Next]_vars

TypeOK ==
  /\ now \in 0..Horizon /\ row.state \in States /\ outcome \in Results
  /\ row.version \in 0..Versions /\ row.previous \in 0..Versions
  /\ row.name \in 0..2 /\ row.duration \in Durations \cup {0}
  /\ row.deadline \in 0..(Horizon + Versions + 3)
  /\ row.frozen \in 0..(Versions + 3)
  /\ \A d \in 1..Devices :
       /\ requests[d].op \in Ops \cup {"none"}
       /\ requests[d].sampled \in 0..now /\ requests[d].version \in 0..row.version
VersionCommitsOnce == "once" \notin faults
ExactRetrySucceeds == "retry" \notin faults
TimeConserved ==
  CASE row.state = "running" -> row.ran + row.deadline - row.segment = row.duration
    [] row.state = "paused" -> row.ran + row.frozen = row.duration /\ row.frozen > 0
    [] OTHER -> TRUE
ExpiryAtCommit == "expiry" \notin faults
ExpiredRemainsVisible == "visibility" \notin faults
RemovalIsPermanent ==
  ~retired \/ (row.state \in Terminal /\ row.name = 0 /\ row.duration = 0)
PublicationIsAtomic == "atomic" \notin faults /\ changes = row.version
====
