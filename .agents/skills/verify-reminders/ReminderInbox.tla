---- MODULE ReminderInbox ----
EXTENDS Integers
CONSTANT Broken
VARIABLES display, active, item, version, serial, mode, original, sent,
          retryOK, exclusionOK, pauseOK

State == <<display, active, item, version, serial, mode, original, sent,
           retryOK, exclusionOK, pauseOK>>
Empty == [display |-> 0, item |-> 0, version |-> 0, action |-> "", operation |-> 0]

Init ==
  /\ display = 1 /\ active = TRUE /\ item = 1 /\ version = 1 /\ serial = 0 /\ mode = "ready"
  /\ original = Empty /\ sent = Empty
  /\ retryOK = TRUE /\ exclusionOK = TRUE /\ pauseOK = TRUE

Click(action) ==
  /\ active /\ serial < 2
  /\ mode = "ready" \/ Broken = "allow-overlap"
  /\ serial' = serial + 1 /\ mode' = "pending"
  /\ sent' = [display |-> display, item |-> item, version |-> version,
              action |-> action, operation |-> serial']
  /\ original' = sent'
  /\ exclusionOK' = (exclusionOK /\ mode = "ready")
  /\ UNCHANGED <<display, active, item, version, retryOK, pauseOK>>

Lost ==
  /\ mode = "pending" /\ mode' = "uncertain"
  /\ UNCHANGED <<display, active, item, version, serial, original, sent, retryOK, exclusionOK, pauseOK>>

Retry ==
  /\ active /\ mode = "uncertain" /\ mode' = "pending"
  /\ sent' = [original EXCEPT !.display = display,
                  !.operation = IF Broken = "new-retry-id" THEN 3 ELSE @]
  /\ retryOK' = (retryOK /\ sent' = original)
  /\ UNCHANGED <<display, active, item, version, serial, original, exclusionOK, pauseOK>>

Resolve ==
  /\ mode = "pending" /\ mode' = "ready"
  /\ UNCHANGED <<display, active, item, version, serial, original, sent, retryOK, exclusionOK, pauseOK>>

Poll(nextItem, nextVersion) ==
  /\ active /\ item' = nextItem /\ version' = nextVersion
  /\ UNCHANGED <<display, active, serial, mode, original, sent, retryOK, exclusionOK, pauseOK>>

Pause ==
  /\ active /\ active' = FALSE
  /\ mode' = IF Broken = "forget-on-pause" /\ mode = "uncertain" THEN "ready" ELSE mode
  /\ pauseOK' = (pauseOK /\ mode' = mode)
  /\ UNCHANGED <<display, item, version, serial, original, sent, retryOK, exclusionOK>>

Wake ==
  /\ ~active /\ active' = TRUE
  /\ UNCHANGED <<display, item, version, serial, mode, original, sent, retryOK, exclusionOK, pauseOK>>

Rebind ==
  /\ display' = 3 - display
  /\ mode' = IF Broken = "reuse-other-display" THEN mode ELSE "ready"
  /\ UNCHANGED <<active, item, version, serial, original, sent, retryOK, exclusionOK, pauseOK>>

InboxRetry == retryOK
InboxExclusion == exclusionOK
InboxPause == pauseOK

Next ==
  \/ Lost \/ Retry \/ Resolve \/ Pause \/ Wake \/ Rebind
  \/ \E action \in {"dismiss", "snooze"}: Click(action)
  \/ \E i \in 1..2, v \in 1..2: Poll(i, v)

Spec == Init /\ [][Next]_State
====
