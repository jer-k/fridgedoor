---- MODULE PairingPresence ----
EXTENDS Integers

CONSTANT Broken
VARIABLES link, serial, checked, lastSeen, quiet
State == <<link, serial, checked, lastSeen, quiet>>

Init ==
  /\ link = 1 /\ serial = 1 /\ checked = 0 /\ lastSeen = 0 /\ quiet = TRUE

Read ==
  /\ checked = 0 /\ link # 0 /\ lastSeen = 0
  /\ checked' = link
  /\ UNCHANGED <<link, serial, lastSeen, quiet>>

Unlink ==
  /\ link # 0 /\ link' = 0
  /\ UNCHANGED <<serial, checked, lastSeen, quiet>>

Pair ==
  /\ link = 0 /\ serial < 2 /\ serial' = serial + 1
  /\ link' = serial' /\ lastSeen' = 0
  /\ UNCHANGED <<checked, quiet>>

Touch ==
  /\ checked # 0
  /\ LET writes == lastSeen = 0 /\ (link = checked \/ (link # 0 /\ Broken = "touch-display"))
     IN /\ lastSeen' = IF writes THEN 1 ELSE lastSeen
        /\ quiet' = (quiet /\ (writes => link = checked))
  /\ checked' = 0
  /\ UNCHANGED <<link, serial>>

Next == Read \/ Unlink \/ Pair \/ Touch
PresenceIdentity == quiet
Spec == Init /\ [][Next]_State
====
