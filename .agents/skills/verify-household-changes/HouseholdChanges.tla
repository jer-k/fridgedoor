-------------------------- MODULE HouseholdChanges --------------------------
EXTENDS Naturals

CONSTANTS Writes, Outage, LateSubscriber, ReadFailures, Legacy

VARIABLES db, tx, link, phase, wire, shared, screen, shown, offline, late
vars == <<db, tx, link, phase, wire, shared, screen, shown, offline, late>>

Sources == {"household", "calendar"}
Kinds == {"ready", "changed", "disconnected"}
Empty == [kind |-> "none", rev |-> 0]
Lost == [kind |-> "disconnected", rev |-> 0]
Signal(kind, rev) == [kind |-> kind, rev |-> rev]
Delays == {1, 2, 4, 8, 16, 30}
Max(a, b) == IF a > b THEN a ELSE b
Double(delay) == IF delay < 16 THEN delay * 2 ELSE 30
Available == link.network /= "down"
Listening(s) == wire.subscribed >= IF s = "household" THEN 1 ELSE 2
Live == phase = "body" /\ ~link.silent

\* HouseholdConnection's shared layer starts one request for the first screen.
Init ==
    /\ db = 0
    /\ tx = [phase |-> "idle", source |-> "household"]
    /\ phase = "idle"
    /\ link = [network |-> "up", silent |-> FALSE,
                age |-> 0, delay |-> 1,
                wait |-> 1, requests |-> 0, badReset |-> FALSE]
    /\ wire = [subscribed |-> 0, ready |-> FALSE, required |-> 0, forwarded |-> 0,
                slots |-> [s \in Sources |-> 0]]
    /\ shared = [inbox |-> Empty, replay |-> Empty]
    /\ screen = [read |-> IF Legacy = "type" THEN "invalid" ELSE "queued", snapshot |-> 0,
                  heard |-> 0, failed |-> FALSE]
    /\ shown = 0 /\ offline = FALSE
    /\ late = [joined |-> FALSE, pending |-> FALSE, heard |-> 0, offline |-> FALSE]

\* A store modifies data inside SqlClient.withTransaction and registers notify/notifyChange.
BeginWrite(s) ==
    /\ tx.phase = "idle" /\ db < Writes
    /\ tx' = [phase |-> "writing", source |-> s]
    /\ UNCHANGED <<phase, shown, offline, db, link, wire, shared, screen, late>>

\* SqlClient commits the data before running its afterCommit callbacks.
Commit ==
    /\ tx.phase = "writing"
    /\ db' = db + 1
    /\ tx' = [tx EXCEPT !.phase = "committed"]
    /\ UNCHANGED <<phase, shown, offline, link, wire, shared, screen, late>>

\* SqlClient discards afterCommit callbacks when a transaction rolls back.
Rollback ==
    /\ tx.phase = "writing"
    /\ tx' = [tx EXCEPT !.phase = "idle"]
    /\ wire' = IF Legacy = "publishRollback" /\ Listening(tx.source)
               THEN [wire EXCEPT !.slots[tx.source] = db + 1] ELSE wire
    /\ UNCHANGED <<phase, shown, offline, db, link, shared, screen, late>>

\* HouseholdChanges.notify / CalendarStore.notifyChange publish to their sliding PubSubs.
Publish ==
    /\ tx.phase = "committed"
    /\ tx' = [tx EXCEPT !.phase = "idle"]
    /\ wire' = IF Listening(tx.source)
               THEN [wire EXCEPT !.slots[tx.source] = db, !.required = Max(@, db)]
               ELSE wire
    /\ UNCHANGED <<phase, shown, offline, db, link, shared, screen, late>>

\* HouseholdConnection enters connect after the shared upstream starts or backoff ends.
BeginAttempt ==
    /\ phase = "idle"
    /\ phase' = "headers"
    /\ link' = [link EXCEPT !.silent = ~Available, !.requests = 1]
    /\ UNCHANGED <<shown, offline, db, tx, wire, shared, screen, late>>

\* HttpApiClient receives the response headers; the raw body is watched from here.
Headers ==
    /\ phase = "headers" /\ ~link.silent
    /\ phase' = "body"
    /\ UNCHANGED <<shown, offline, db, tx, link, wire, shared, screen, late>>

\* HouseholdChanges.changes acquires its subscription before entering Stream.merge.
SubscribeHousehold ==
    /\ Live /\ wire.subscribed = 0
    /\ wire' = [wire EXCEPT !.subscribed = 1]
    /\ UNCHANGED <<phase, shown, offline, db, tx, link, shared, screen, late>>

\* CalendarStore.changes acquires the calendar subscription before yielding ready.
SubscribeCalendar ==
    /\ Live /\ wire.subscribed = 1
    /\ wire' = [wire EXCEPT !.subscribed = 2]
    /\ UNCHANGED <<phase, shown, offline, db, tx, link, shared, screen, late>>

\* Stream.share sends a chunk to active subscribers and saves it for replay.
Broadcast(event) ==
    /\ shared' = [inbox |-> event, replay |-> event]
    /\ late' = [late EXCEPT !.pending = late.joined]

\* CalendarStore emits ready; ChangesHandlers encodes it and the client broadcasts it.
SendReady ==
    /\ Live /\ ~wire.ready
    /\ wire.subscribed >= IF Legacy = "earlyReady" THEN 1 ELSE 2
    /\ wire' = [wire EXCEPT !.ready = TRUE, !.required = Max(@, db), !.forwarded = Max(@, db)]
    /\ Broadcast(Signal("ready", db))
    /\ UNCHANGED <<phase, shown, offline, db, tx, link, screen>>

\* ChangesHandlers forwards either bus; the decoded signal replaces the oldest shared slot.
ForwardChange(s) ==
    /\ Live /\ wire.slots[s] > 0
    /\ wire' = [wire EXCEPT !.slots[s] = 0, !.forwarded = Max(@, wire.slots[s])]
    /\ IF Legacy = "dropChange" THEN UNCHANGED <<shared, late>>
       ELSE Broadcast(Signal("changed", wire.forwarded'))
    /\ UNCHANGED <<phase, shown, offline, db, tx, link, screen>>

\* HttpApiBuilder sends a comment every 15 seconds; watchBody sees the bytes before decoding.
KeepAlive ==
    /\ Live /\ link.age < 2
    /\ link' = [link EXCEPT !.age = @ + 1]
    /\ UNCHANGED <<phase, shown, offline, db, tx, wire, shared, screen, late>>

\* HttpClient keeps a socket open while its header wait or body pull stops making progress.
NetworkGoesSilent ==
    /\ Outage /\ link.network \in {"up", "afterClose"} /\ phase \in {"headers", "body"}
    /\ link' = [link EXCEPT !.network = "down", !.silent = TRUE]
    /\ UNCHANGED <<phase, shown, offline, db, tx, wire, shared, screen, late>>

\* The network allows future HttpClient requests while a prior socket stays stranded.
NetworkRecovers ==
    /\ link.network = "down"
    /\ link' = [link EXCEPT !.network = "recovered"]
    /\ UNCHANGED <<phase, shown, offline, db, tx, wire, shared, screen, late>>

\* HouseholdConnection ends the request scope, broadcasts disconnected and doubles the next delay.
EndRequest(network, stable) ==
    LET reset == stable \/ (Legacy = "silenceResets" /\ phase = "body" /\ link.silent)
        wait == IF reset THEN 1 ELSE link.delay
    IN /\ phase' = "waiting"
       /\ link' = [link EXCEPT !.network = network, !.silent = FALSE,
                     !.age = 0, !.wait = wait, !.delay = Double(wait), !.requests = 0,
                     !.badReset = @ \/ (reset /\ ~stable /\ link.delay > 1)]
       /\ wire' = [subscribed |-> 0, ready |-> FALSE, required |-> 0, forwarded |-> 0,
                    slots |-> [s \in Sources |-> 0]]
       /\ Broadcast(Lost)
       /\ UNCHANGED <<shown, offline, db, tx, screen>>

\* The stream ends normally or fails and HouseholdConnection publishes disconnected.
CleanClose ==
    /\ Outage /\ link.network = "up" /\ phase \in {"headers", "body"}
    /\ EndRequest("afterClose", link.age = 2)

\* The header timeout or watchBody silence deadline closes the HTTP scope before disconnected.
SilenceDeadline ==
    /\ link.silent
    /\ \/ phase = "headers" /\ Legacy /= "noHeaderTimeout"
       \/ phase = "body" /\ Legacy /= "noBodyTimeout"
    /\ EndRequest(link.network, link.age = 2)

\* Stream.forever waits for the backoff before starting another request.
BackoffElapsed ==
    /\ phase = "waiting"
    /\ phase' = "idle"
    /\ UNCHANGED <<shown, offline, db, tx, link, wire, shared, screen, late>>

\* Stream.share replays its latest chunk, with no second HTTP request.
JoinLate ==
    /\ LateSubscriber /\ ~late.joined
    /\ late' = [late EXCEPT !.joined = TRUE, !.pending = shared.replay.kind /= "none"]
    /\ link' = IF Legacy = "duplicate" /\ link.requests = 1
               THEN [link EXCEPT !.requests = 2] ELSE link
    /\ UNCHANGED <<phase, shown, offline, db, tx, wire, shared, screen>>

\* Raw HouseholdConnection consumers treat ready and changed as connected.
DeliverLate ==
    /\ late.pending
    /\ late' = [late EXCEPT !.pending = FALSE, !.heard = Max(@, shared.replay.rev),
                            !.offline = shared.replay.kind = "disconnected"]
    /\ UNCHANGED <<phase, shown, offline, db, tx, link, wire, shared, screen>>

\* A ready/changed subscription invokes invalidation; Query.invalidateEntry replaces an in-flight fetch.
Deliver(kind) ==
    /\ shared.inbox.kind = kind
    /\ shared' = [shared EXCEPT !.inbox = Empty]
    /\ offline' = (kind = "disconnected")
    /\ screen' = IF offline' THEN screen
                 ELSE [screen EXCEPT !.read = "queued", !.snapshot = 0,
                                     !.heard = Max(@, shared.inbox.rev)]
    /\ UNCHANGED <<phase, shown, db, tx, link, wire, late>>

\* Query.startFetch waits for interrupted cleanup, then the server reads committed state.
StartRead ==
    /\ screen.read = "queued"
    /\ screen' = [screen EXCEPT !.read = "running", !.snapshot = db]
    /\ UNCHANGED <<phase, shown, offline, db, tx, link, wire, shared, late>>

\* Query.onFetchExit stores only the current generation; a failure can retain previousSuccess.
FinishRead(failed) ==
    /\ screen.read = "running"
    /\ ~failed \/ ReadFailures
    /\ screen' = [screen EXCEPT !.read = "idle", !.snapshot = 0, !.failed = failed]
    /\ shown' = IF failed \/ Legacy = "staleRead" THEN shown ELSE screen.snapshot
    /\ UNCHANGED <<phase, offline, db, tx, link, wire, shared, late>>

\* A watched read with a transient failure arms the interval until the next fetch.
RetryRead ==
    /\ Legacy /= "noReadRetry"
    /\ screen.read = "idle" /\ screen.failed
    /\ screen' = [screen EXCEPT !.read = "queued"]
    /\ UNCHANGED <<phase, shown, offline, db, tx, link, wire, shared, late>>

\* The HouseholdConnection subscription can pull any of its three event kinds.
DeliverSignal == \E kind \in Kinds : Deliver(kind)

Next ==
    \/ \E s \in Sources : BeginWrite(s) \/ ForwardChange(s)
    \/ Commit \/ Rollback \/ Publish
    \/ BeginAttempt \/ Headers \/ SubscribeHousehold \/ SubscribeCalendar \/ SendReady
    \/ KeepAlive \/ CleanClose \/ NetworkGoesSilent \/ NetworkRecovers \/ SilenceDeadline \/ BackoffElapsed
    \/ JoinLate \/ DeliverLate \/ DeliverSignal \/ StartRead \/ RetryRead \/ FinishRead(FALSE) \/ FinishRead(TRUE)

Spec == Init /\ [][Next]_vars
    /\ WF_vars(Publish)
    /\ WF_vars(BeginAttempt) /\ WF_vars(Headers) /\ WF_vars(BackoffElapsed) /\ WF_vars(SilenceDeadline)
    /\ WF_vars(SubscribeHousehold) /\ WF_vars(SubscribeCalendar) /\ WF_vars(SendReady)
    /\ \A s \in Sources : WF_vars(ForwardChange(s))
    /\ WF_vars(DeliverSignal) /\ WF_vars(DeliverLate) /\ WF_vars(StartRead) /\ WF_vars(RetryRead)
    /\ WF_vars(FinishRead(FALSE) \/ FinishRead(TRUE))

TypeOK ==
    LET revisions == 0..Writes
        events == [kind : {"none", "ready", "changed", "disconnected"}, rev : revisions]
    IN /\ db \in revisions
       /\ tx \in [phase : {"idle", "writing", "committed"}, source : Sources]
       /\ phase \in {"idle", "headers", "body", "waiting"}
       /\ link \in [network : {"up", "afterClose", "down", "recovered"},
                    silent : BOOLEAN, age : 0..2, delay : Delays, wait : Delays,
                    requests : 0..2, badReset : BOOLEAN]
       /\ wire \in [subscribed : 0..2, ready : BOOLEAN, required : revisions, forwarded : revisions,
                    slots : [Sources -> revisions]]
       /\ shared \in [inbox : events, replay : events]
       /\ screen \in [read : {"idle", "queued", "running"}, snapshot : revisions, heard : revisions, failed : BOOLEAN]
       /\ shown \in revisions /\ offline \in BOOLEAN
       /\ late \in [joined : BOOLEAN, pending : BOOLEAN, heard : revisions, offline : BOOLEAN]

ReadyAfterSubscribed == wire.ready => wire.subscribed = 2
NoSignalBeforeCommit ==
    /\ \A s \in Sources : wire.slots[s] <= db
    /\ shared.inbox.rev <= db /\ shared.replay.rev <= db
CoalescingKeepsLatest ==
    /\ wire.required <= Max(Max(screen.heard, shared.inbox.rev),
                             Max(wire.slots["household"], wire.slots["calendar"]))
    /\ late.joined => wire.forwarded <= Max(late.heard, IF late.pending THEN shared.replay.rev ELSE 0)
BackoffBounded == link.wait \in Delays /\ link.delay \in Delays /\ ~link.badReset
OneConnection == link.requests <= 1
SilentLinkDetected == link.silent ~> (phase = "waiting")
EventuallyFresh ==
    ((<>[]Available) /\ SF_vars(FinishRead(FALSE)))
    => <>[](shown = db /\ ~offline /\ ~late.offline)
=============================================================================
