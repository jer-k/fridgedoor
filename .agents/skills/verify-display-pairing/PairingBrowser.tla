---- MODULE PairingBrowser ----
EXTENDS Integers, FiniteSets

CONSTANT Broken
VARIABLES serial, generation, lease, now, requests, shown, code, deadline, violation, observed
State == <<serial, generation, lease, now, requests, shown, code, deadline, violation, observed>>

Tabs == 1..2
Idle == [kind |-> "idle", generation |-> 0, code |-> 0, until |-> 0]
Init ==
  /\ serial = 0 /\ generation = 0 /\ lease = 0 /\ now = 0
  /\ requests = [t \in Tabs |-> Idle]
  /\ shown = [t \in Tabs |-> 0] /\ code = 0 /\ deadline = 0
  /\ violation = "none" /\ observed = "none"

Tick ==
  /\ now < 4 /\ now' = now + 1
  /\ UNCHANGED <<serial, generation, lease, requests, shown, code, deadline, violation, observed>>

Begin(t) ==
  /\ requests[t] = Idle /\ serial < 2
  /\ LET available == now >= lease
         inFlight == \E p \in Tabs: requests[p].kind \in {"start", "fallback"} /\ now < requests[p].until
     IN /\ serial' = IF available THEN serial + 1 ELSE serial
        /\ generation' = IF available THEN serial' ELSE generation
        /\ lease' = IF available THEN now + (IF Broken = "short-lease" THEN 1 ELSE 3) ELSE lease
        /\ requests' = IF available THEN [requests EXCEPT ![t] =
                            [Idle EXCEPT !.kind = "start", !.generation = generation', !.until = now + 3]] ELSE requests
        /\ shown' = IF available THEN [shown EXCEPT ![t] = 0] ELSE shown
        /\ observed' = IF available THEN "sent" ELSE "changed"
        /\ violation' = IF violation = "none" /\ available /\ inFlight
                        THEN "lease" ELSE violation
  /\ UNCHANGED <<now, code, deadline>>

Observe(t, kind) ==
  /\ requests[t] = Idle /\ generation > 0
  /\ kind = "status" \/ now >= lease
  /\ requests' = [requests EXCEPT ![t] =
                   [Idle EXCEPT !.kind = kind, !.generation = generation, !.code = shown[t]]]
  /\ UNCHANGED <<serial, generation, lease, now, shown, code, deadline, violation, observed>>

CommitStart(t) ==
  /\ requests[t].kind = "start" /\ requests[t].code = 0
  /\ code' = requests[t].generation /\ deadline' = now + 2
  /\ requests' = [requests EXCEPT ![t].code = code']
  /\ UNCHANGED <<serial, generation, lease, now, shown, violation, observed>>

Fallback(t) ==
  /\ requests[t].kind = "start" /\ requests[t].code = 0
  /\ requests' = [requests EXCEPT ![t].kind = "fallback"]
  /\ UNCHANGED <<serial, generation, lease, now, shown, code, deadline, violation, observed>>

Finish(t, reply) ==
  /\ reply # "code" \/ (requests[t].code # 0 /\ requests[t].kind = "start")
  /\ requests[t] # Idle
  /\ LET req == requests[t]
         matches == req.generation = generation
         change == matches \/ Broken = "stale-reply"
         starting == req.kind \in {"start", "fallback"}
         replace == change /\ req.kind = "fallback" /\ reply = "unlinked" /\ serial < 2
         clear == change /\ reply = "unlinked" /\
                  (req.kind = "unlink" \/ (req.kind = "status" /\ Broken = "drop-uncertain"))
         valid == reply = "code" /\ now < deadline
         visible == change /\ reply = "code" /\ (valid \/ Broken = "show-stale-code")
     IN /\ serial' = IF replace THEN serial + 1 ELSE serial
        /\ generation' = IF replace THEN serial' ELSE IF clear THEN 0 ELSE generation
        /\ lease' = IF change /\ starting THEN now ELSE lease
        /\ shown' = [shown EXCEPT ![t] = IF visible THEN req.code ELSE 0]
        /\ observed' = IF change THEN reply ELSE "changed"
        /\ violation' = IF violation # "none" THEN violation
                        ELSE IF ~matches /\ change THEN "fresh"
                        ELSE IF req.kind = "status" /\ clear THEN "uncertain"
                        ELSE IF visible /\ ~valid THEN "code" ELSE "none"
  /\ requests' = [requests EXCEPT ![t] = Idle]
  /\ UNCHANGED <<now, code, deadline>>

ReplaceProof ==
  /\ generation > 0 /\ serial < 2 /\ now >= lease
  /\ serial' = serial + 1 /\ generation' = serial'
  /\ UNCHANGED <<lease, now, requests, shown, code, deadline, violation, observed>>

Next ==
  \/ Tick
  \/ ReplaceProof
  \/ \E t \in Tabs: Begin(t)
  \/ \E t \in Tabs: CommitStart(t)
  \/ \E t \in Tabs: Fallback(t)
  \/ \E t \in Tabs, k \in {"unlink", "status"}: Observe(t, k)
  \/ \E t \in Tabs, reply \in {"lost", "unlinked", "linked", "code"}: Finish(t, reply)

StartLease == violation # "lease"
FreshReply == violation # "fresh"
UncertainProof == violation # "uncertain"
CheckedCode == violation # "code"
Spec == Init /\ [][Next]_State
====
