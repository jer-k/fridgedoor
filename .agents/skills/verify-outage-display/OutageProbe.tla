---- MODULE OutageProbe ----
EXTENDS Integers
CONSTANT Broken
VARIABLES state, ticks, probes
vars == <<state, ticks, probes>>
Init == /\ state = "connected" /\ ticks = 0 /\ probes = 0
Disconnect ==
  /\ state = "connected"
  /\ state' = "disconnected"
  /\ ticks' = 0
  /\ probes' = IF Broken = "immediate" THEN 1 ELSE 0
Reconnect ==
  /\ state = "disconnected"
  /\ state' = "connected"
  /\ UNCHANGED <<ticks, probes>>
Tick ==
  /\ state = "disconnected"
  /\ ticks < 2
  /\ ticks' = ticks + 1
  /\ probes' = IF ticks' = 2 THEN 1 ELSE probes
  /\ UNCHANGED state
Spec == Init /\ [][Disconnect \/ Reconnect \/ Tick]_vars
BriefQuiet == ticks < 2 => probes = 0
====
