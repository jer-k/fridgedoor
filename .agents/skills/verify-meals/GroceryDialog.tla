---- MODULE GroceryDialog ----
EXTENDS Integers
CONSTANT Broken
VARIABLES phase, latest, reviewed, list, pantry, shown, posted, result, faults
state == <<phase, latest, reviewed, list, pantry, shown, posted, result, faults>>
Empty == <<>>
Init ==
  /\ phase = "editing" /\ latest = 1 /\ reviewed = 1 /\ list = 1 /\ pantry = 0
  /\ shown = Empty /\ posted = Empty /\ result = "none"
  /\ faults = [name \in {"confirmation", "refresh", "retry", "pantry"} |-> FALSE]

PeerEdit ==
  /\ latest = 1 /\ latest' = 2
  /\ UNCHANGED <<phase, reviewed, list, pantry, shown, posted, result, faults>>

Choose(destination) ==
  /\ phase = "editing" /\ list' = destination
  /\ UNCHANGED <<phase, latest, reviewed, pantry, shown, posted, result, faults>>

Exclude ==
  /\ phase = "editing" /\ pantry' = reviewed
  /\ UNCHANGED <<phase, latest, reviewed, list, shown, posted, result, faults>>

LoadLatest ==
  /\ phase \in {"editing", "confirming"} /\ reviewed # latest
  /\ reviewed' = latest /\ phase' = "editing"
  /\ pantry' = IF Broken = "carry-old-pantry" THEN pantry ELSE 0
  /\ faults' = [faults EXCEPT !.pantry = @ \/ pantry' # 0]
  /\ UNCHANGED <<latest, list, shown, posted, result>>

Prepare ==
  /\ phase = "editing"
  /\ reviewed = latest
  /\ shown' = [list |-> list, revision |-> reviewed, selection |-> IF pantry = 0 THEN <<1, 2>> ELSE <<1>>, id |-> 1]
  /\ phase' = "confirming"
  /\ UNCHANGED <<latest, reviewed, list, pantry, posted, result, faults>>

Send ==
  /\ phase = "confirming"
  /\ LET fresh == shown.revision = latest
     IN /\ fresh \/ Broken = "ignore-refresh"
        /\ posted' = IF Broken = "send-all" THEN [shown EXCEPT !.selection = <<1, 2>>] ELSE shown
        /\ faults' = [faults EXCEPT !.confirmation = @ \/ posted' # shown,
                                     !.refresh = @ \/ ~fresh]
  /\ phase' = "sending" /\ result' = "none"
  /\ UNCHANGED <<latest, reviewed, list, pantry, shown>>

Receive ==
  /\ phase = "sending" /\ phase' = "sent" /\ result' = "receipt"
  /\ UNCHANGED <<latest, reviewed, list, pantry, shown, posted, faults>>

Timeout ==
  /\ phase = "sending" /\ phase' = "unconfirmed"
  /\ UNCHANGED <<latest, reviewed, list, pantry, shown, posted, result, faults>>

Retry ==
  /\ phase = "unconfirmed" /\ phase' = "sending"
  /\ posted' = IF Broken = "new-attempt" THEN [posted EXCEPT !.id = 2] ELSE posted
  /\ faults' = [faults EXCEPT !.retry = @ \/ posted' # posted]
  /\ UNCHANGED <<latest, reviewed, list, pantry, shown, result>>

Close ==
  /\ phase = "unconfirmed" /\ phase' = "closed"
  /\ UNCHANGED <<latest, reviewed, list, pantry, shown, posted, result, faults>>

Next ==
  \/ PeerEdit \/ Exclude \/ LoadLatest \/ Prepare \/ Send \/ Receive \/ Timeout \/ Retry \/ Close
  \/ \E destination \in 1..2: Choose(destination)

ConfirmedPayload == ~faults.confirmation
ReviewAgain == ~faults.refresh
SameAttempt == ~faults.retry
SameMeaning == ~faults.pantry
Spec == Init /\ [][Next]_state
====
