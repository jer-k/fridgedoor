---- MODULE AllowanceChore ----
EXTENDS Integers

CONSTANT Broken
VARIABLES task, live, rule, title, done, offer, eligibleDone, first, version, claimed, lifetimeOK

Empty == [amount |-> 0, title |-> 0]
State == <<task, live, rule, title, done, offer, eligibleDone, first, version, claimed, lifetimeOK>>
Init ==
  /\ task = 1 /\ live = TRUE /\ rule = 1 /\ title = 1
  /\ done = FALSE /\ eligibleDone = FALSE /\ offer = Empty /\ first = Empty /\ version = 0
  /\ claimed = FALSE /\ lifetimeOK = TRUE

Pending == live /\ done /\ offer # Empty /\ ~claimed

Edit(amount, name) ==
  /\ live
  /\ (amount > 0 \/ ~Pending \/ Broken = "disable-pending-bonus")
  /\ rule' = amount /\ title' = name
  /\ UNCHANGED <<task, live, done, offer, eligibleDone, first, version, claimed, lifetimeOK>>

Complete ==
  /\ live /\ ~done /\ version < 4
  /\ done' = TRUE /\ eligibleDone' = (rule > 0) /\ version' = version + 1
  /\ LET current == [amount |-> rule, title |-> title]
     IN /\ offer' = IF rule = 0 THEN Empty
                    ELSE IF first = Empty \/ Broken = "reprice"
                         THEN current ELSE first
        /\ first' = IF first = Empty /\ rule > 0 THEN current ELSE first
  /\ UNCHANGED <<task, live, rule, title, claimed, lifetimeOK>>

Undo ==
  /\ live /\ done /\ version < 4
  /\ done' = FALSE /\ eligibleDone' = FALSE /\ version' = version + 1
  /\ UNCHANGED <<task, live, rule, title, offer, first, claimed, lifetimeOK>>

Claim ==
  /\ Pending /\ claimed' = TRUE
  /\ UNCHANGED <<task, live, rule, title, done, offer, eligibleDone, first, version, lifetimeOK>>

Remove ==
  /\ live /\ task = 1 /\ (~Pending \/ Broken = "drop-task-offer")
  /\ live' = FALSE /\ lifetimeOK' = (lifetimeOK /\ ~Pending)
  /\ UNCHANGED <<task, rule, title, done, offer, eligibleDone, first, version, claimed>>

Recreate ==
  /\ ~live
  /\ task' = 2 /\ live' = TRUE /\ rule' = 0 /\ title' = 1
  /\ done' = FALSE /\ eligibleDone' = FALSE /\ offer' = Empty /\ first' = Empty /\ version' = 0 /\ claimed' = FALSE
  /\ UNCHANGED lifetimeOK

ChoreSnapshot ==
  /\ (offer = Empty \/ offer = first)
  /\ Pending = (live /\ eligibleDone /\ ~claimed)
TaskLifetime == lifetimeOK
PendingBonusEnabled == Pending => rule > 0

Next ==
  \/ \E amount \in 0..2, name \in 1..2: Edit(amount, name)
  \/ Complete \/ Undo \/ Claim \/ Remove \/ Recreate

Spec == Init /\ [][Next]_State
====
