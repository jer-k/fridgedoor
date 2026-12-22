---- MODULE PairingAttempts ----
EXTENDS Integers

CONSTANTS Broken, Mode
VARIABLES attempts, used, window, pending, reserved
State == <<attempts, used, window, pending, reserved>>

Actions == {"start", "approve"}
Limit(a) == IF a = "start" THEN 16 ELSE 10
Zero == [a \in Actions |-> 0]
Init ==
  /\ attempts = Zero /\ used = Zero /\ window = 0
  /\ pending = IF Mode = "capacity" THEN 31 ELSE 0
  /\ reserved = [t \in 1..2 |-> FALSE]

Attempt(a, miss) ==
  /\ used[a] <= Limit(a)
  /\ attempts[a] < Limit(a) \/ (Broken = "extra-attempt" /\ a = "approve")
  /\ used' = [used EXCEPT ![a] = @ + 1]
  /\ attempts' = IF miss /\ Broken = "rollback-miss" THEN attempts ELSE [attempts EXCEPT ![a] = @ + 1]
  /\ UNCHANGED <<window, pending, reserved>>

Roll ==
  /\ window = 0
  /\ window' = 1
  /\ attempts' = Zero /\ used' = Zero
  /\ UNCHANGED <<pending, reserved>>

CheckSlot(t) ==
  /\ ~reserved[t] /\ pending < 32
  /\ reserved' = [reserved EXCEPT ![t] = TRUE]
  /\ UNCHANGED <<attempts, used, window, pending>>

Insert(t) ==
  /\ reserved[t] /\ pending <= 32
  /\ pending' = IF pending < 32 \/ Broken = "stale-capacity" THEN pending + 1 ELSE pending
  /\ reserved' = [reserved EXCEPT ![t] = FALSE]
  /\ UNCHANGED <<attempts, used, window>>

Next ==
  IF Mode = "capacity" THEN \E t \in 1..2: CheckSlot(t) \/ Insert(t)
  ELSE Roll \/ (\E a \in Actions, miss \in BOOLEAN: Attempt(a, miss))

AttemptBudget == \A a \in Actions: attempts[a] <= Limit(a)
FailedGuessCounts == attempts = used
PendingCapacity == pending <= 32
Spec == Init /\ [][Next]_State
====
