---- MODULE KitchenTimerDisplay ----
EXTENDS Integers, FiniteSets, Sequences

CONSTANTS Horizon, Broken, Workload
VARIABLES clock, sampled, watched, online, live, read, requested, cache, scheduled, finished, count, guard, faults,
          version, shown, saving, unconfirmed, sent

projectionOnly == <<clock, sampled, watched, live, requested, cache, scheduled, finished, count, guard>>
panelOnly == <<version, shown, saving, unconfirmed, sent>>
vars == <<projectionOnly, panelOnly, online, read, faults>>
Timers == 1..2
Deadline(id) == 2 * id + 2
Never == Horizon + 10
Empty == [present |-> {}, estimates |-> <<Never, Never>>, received |-> 0, anchor |-> 0]
Max(a, b) == IF a > b THEN a ELSE b
Abs(x) == IF x < 0 THEN -x ELSE x
Passed(data, at) == {id \in data.present : data.estimates[id] <= Max(at, data.received)}
Futures(data, at) == {data.estimates[id] : id \in data.present \ Passed(data, at)}
First(data, at) ==
  LET times == Futures(data, at)
  IN IF times = {} THEN Never ELSE CHOOSE t \in times : \A other \in times : t <= other

ProjectionMode == Workload = "projection" /\ UNCHANGED panelOnly

ProjectionFields ==
  /\ clock = 0 /\ sampled = 0 /\ watched = FALSE /\ live = Timers
  /\ requested = 0 /\ cache = Empty
  /\ scheduled = Never /\ finished = {} /\ count = 0 /\ guard = "blocked"

Render(data, status, at) ==
  /\ ProjectionMode
  /\ cache' = data /\ read' = status /\ sampled' = at
  /\ finished' = Passed(data, at)
  /\ count' = Cardinality(finished')
  /\ scheduled' = IF Broken = "skip-first-deadline" /\ Cardinality(Futures(data, at)) = 2
                  THEN CHOOSE t \in Futures(data, at) : t /= First(data, at)
                  ELSE First(data, at)
  /\ guard' = IF finished' = {} /\
                (status \in {"ok", "refreshing"} \/ (Broken = "clear-after-failure" /\ status = "failed"))
              THEN "clear" ELSE "blocked"

Mount ==
  /\ ~watched /\ watched' = TRUE /\ requested' = clock
  /\ Render(cache, "loading", clock)
  /\ UNCHANGED <<clock, online, live, faults>>

Unmount ==
  /\ watched /\ watched' = FALSE
  /\ Render(IF Broken = "retain-idle-snapshot" THEN cache ELSE Empty, "idle", clock)
  /\ UNCHANGED <<clock, online, live, requested, faults>>

Remove(id) ==
  /\ ProjectionMode
  /\ id \in live /\ live' = live \ {id}
  /\ UNCHANGED <<clock, sampled, watched, online, read, requested, cache, scheduled, finished, count, guard, faults>>

\* The query runtime starts the refetch on the household event, reconnect or retry edge.
Refresh(reason) ==
  /\ watched /\ read \in {"ok", "failed"}
  /\ CASE reason = "reconnect" -> ~online /\ online' = TRUE
       [] reason = "retry" -> online /\ read = "failed" /\ online' = online
       [] OTHER -> online /\ online' = online
  /\ requested' = clock
  /\ Render(cache, IF read = "ok" THEN "refreshing" ELSE "retrying", sampled)
  /\ UNCHANGED <<clock, watched, live, faults>>

Disconnect ==
  /\ ProjectionMode
  /\ online /\ online' = FALSE
  /\ UNCHANGED <<clock, sampled, watched, live, read, requested, cache, scheduled, finished, count, guard, faults>>

Receive(lag, offset) ==
  LET received == requested + lag
      midpoint == requested + lag \div 2
      anchor == IF Broken = "receive-anchor" THEN received ELSE midpoint
      server == requested + offset
      estimates == [id \in Timers |->
        Deadline(id) + anchor - server]
      data == [present |-> live, estimates |-> estimates, received |-> received, anchor |-> anchor]
  IN /\ read \in {"loading", "refreshing", "retrying"} /\ online
     /\ requested <= clock /\ clock <= received /\ received <= Horizon /\ offset <= lag
     /\ clock' = received
     /\ Render(data, "ok", IF scheduled <= received THEN received ELSE sampled)
     /\ faults' = faults \cup
          (IF \A id \in live : 2 * Abs(estimates[id] - Deadline(id)) <= lag
           THEN {} ELSE {"latency"})
     /\ UNCHANGED <<watched, online, live, requested>>

FailRead ==
  /\ read \in {"loading", "refreshing", "retrying"}
  /\ Render(cache, "failed", sampled)
  /\ UNCHANGED <<clock, watched, online, live, requested, faults>>

Advance(to) ==
  /\ to > clock /\ clock' = to
  /\ Render(cache, read, IF scheduled <= to THEN Max(sampled, to) ELSE sampled)
  /\ UNCHANGED <<watched, online, live, requested, faults>>

\* A scheduler can wake while the device monotonic clock has made less progress.
\* The old sampler promoted that early wake to the estimated deadline.
WakeEarly ==
  /\ scheduled /= Never /\ scheduled > clock
  /\ Render(cache, read, IF Broken = "clamp-early-wake" THEN scheduled ELSE sampled)
  /\ UNCHANGED <<clock, watched, online, live, requested, faults>>

\* A delivery from an earlier sample cannot rewind a mounted display.
LateSample(at) ==
  /\ watched /\ at <= sampled
  /\ Render(cache, read, IF Broken = "accept-old-sample" THEN at ELSE Max(at, sampled))
  /\ faults' = faults \cup (IF sampled' < sampled THEN {"rewind"} ELSE {})
  /\ UNCHANGED <<clock, watched, online, live, requested>>

FreshDimSession == read # "loading" \/ cache.present = {}
GuardRequiresSuccessfulRead == (guard = "clear") <=> (read \in {"ok", "refreshing"} /\ finished = {})
EveryDeadlineSampled ==
  /\ (watched => sampled <= clock) /\ "rewind" \notin faults
  /\ finished = Passed(cache, clock) /\ count = Cardinality(finished)
  /\ scheduled = First(cache, clock)
LatencyBound == "latency" \notin faults

\* The panel workload shares the query status and connectivity but abstracts timer rows.
Ops == {"pause", "resume", "cancel", "dismiss"}
States == {"running", "paused", "expired"}
Request(op, id, v, name, duration) ==
  [op |-> op, id |-> id, version |-> v, name |-> name, duration |-> duration]
NoWrite == Request("none", 0, 0, 0, 0)
Actions(state) ==
  CASE state = "running" -> {"pause", "cancel"}
    [] state = "paused" -> {"resume", "cancel"}
    [] OTHER -> {"dismiss"}

PanelMode == Workload = "panel" /\ UNCHANGED projectionOnly

PanelFields ==
  /\ version = 0 /\ shown = "running" /\ saving = FALSE
  /\ unconfirmed = NoWrite /\ sent = NoWrite

Observe(status, v, state) ==
  /\ PanelMode
  /\ read' = status /\ version' = v /\ shown' = state
  /\ UNCHANGED <<online, saving, unconfirmed, sent, faults>>

Connection(connected) ==
  /\ PanelMode
  /\ online' = connected
  /\ UNCHANGED <<read, version, shown, saving, unconfirmed, sent, faults>>

\* Starts allocate the request ID before the first send. They do not review a timer row.
Start(id, name, duration) ==
  /\ PanelMode
  /\ online /\ ~saving /\ unconfirmed = NoWrite
  /\ saving' = TRUE /\ sent' = Request("start", id, 0, name, duration)
  /\ UNCHANGED <<read, version, shown, online, unconfirmed, faults>>

Settled(op, v) == read = "ok" /\ v = version /\ op \in Actions(shown)

Click(op, v) ==
  /\ PanelMode
  /\ online /\ ~saving /\ unconfirmed = NoWrite
  /\ (Settled(op, v) \/ (Broken = "allow-unsettled" /\ v = version /\ op \in Actions(shown)))
  /\ saving' = TRUE /\ sent' = Request(op, 1, v, 0, 0)
  /\ faults' = faults \cup (IF Settled(op, v) THEN {} ELSE {"review"})
  /\ UNCHANGED <<read, version, shown, online, unconfirmed>>

Respond(result) ==
  /\ PanelMode
  /\ saving /\ saving' = FALSE
  /\ unconfirmed' = IF result = "lost" THEN sent ELSE NoWrite
  /\ UNCHANGED <<read, version, shown, online, sent, faults>>

Retry ==
  /\ PanelMode
  /\ online /\ ~saving /\ unconfirmed /= NoWrite
  /\ saving' = TRUE
  /\ sent' = IF Broken = "change-retry" THEN [unconfirmed EXCEPT !.id = 3 - @] ELSE unconfirmed
  /\ faults' = faults \cup (IF sent' = unconfirmed THEN {} ELSE {"retry"})
  /\ UNCHANGED <<read, version, shown, online, unconfirmed>>

StopRetrying ==
  /\ PanelMode
  /\ ~saving /\ read = "ok" /\ unconfirmed /= NoWrite /\ unconfirmed' = NoWrite
  /\ UNCHANGED <<read, version, shown, online, saving, sent, faults>>

Init ==
  /\ ProjectionFields /\ PanelFields
  /\ online = TRUE /\ faults = {}
  /\ read = IF Workload = "projection" THEN "idle" ELSE "empty"

Next ==
  \/ Mount \/ Unmount \/ Disconnect \/ FailRead \/ WakeEarly
  \/ \E id \in Timers : Remove(id)
  \/ \E reason \in {"changed", "reconnect", "retry"} : Refresh(reason)
  \/ \E lag \in {0, 2}, offset \in 0..2 : Receive(lag, offset)
  \/ \E to \in 1..Horizon : Advance(to)
  \/ \E at \in 0..Horizon : LateSample(at)

  \/ Retry \/ StopRetrying
  \/ \E status \in {"ok", "refreshing", "failed"}, v \in 1..2, state \in States :
       Observe(status, v, state)
  \/ \E connected \in BOOLEAN : Connection(connected)
  \/ \E id \in 1..2, name \in 1..2, duration \in 1..2 : Start(id, name, duration)
  \/ \E op \in Ops, v \in 1..2 : Click(op, v)
  \/ \E result \in {"ok", "lost", "conflict"} : Respond(result)
Spec == Init /\ [][Next]_vars

ActionBindsReview == "review" \notin faults
RetryPreservesRequest == "retry" \notin faults
====
