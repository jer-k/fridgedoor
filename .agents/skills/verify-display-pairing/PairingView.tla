---- MODULE PairingView ----
EXTENDS Integers

CONSTANT Broken
VARIABLES generation, shown, expiry, now, checked
State == <<generation, shown, expiry, now, checked>>

Init ==
  /\ generation = 0 /\ shown = <<0, 0>>
  /\ expiry = 0 /\ now = 0 /\ checked = 0

Start(tab) ==
  /\ generation < 2
  /\ generation' = generation + 1
  /\ shown' = [shown EXCEPT ![tab] = generation']
  /\ expiry' = now + 2
  /\ checked' = 0 /\ UNCHANGED now

Tick ==
  /\ now < 3 /\ now' = now + 1 /\ checked' = 0
  /\ UNCHANGED <<generation, shown, expiry>>

Read(tab) ==
  /\ checked' = tab
  /\ shown' = [shown EXCEPT ![tab] =
       IF now < expiry /\ (shown[tab] = generation \/ Broken = "expiry-only")
       THEN shown[tab] ELSE 0]
  /\ UNCHANGED <<generation, expiry, now>>

Next == Tick \/ (\E tab \in 1..2: Start(tab) \/ Read(tab))
CurrentCodeOnRead == IF checked = 0 THEN TRUE ELSE
                      shown[checked] = 0 \/ (shown[checked] = generation /\ now < expiry)
Spec == Init /\ [][Next]_State
====
