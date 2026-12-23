---------------------------- MODULE Series ----------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES slots, master, preserved, revision, status, single, reviewed, count, expected
Keys == 1..3

Init ==
  /\ slots = [k \in Keys |-> 9] /\ master = 9 /\ preserved = TRUE /\ revision = 0 /\ status = 0
  /\ single = TRUE /\ reviewed = TRUE /\ count = 0 /\ expected = 0

Edit(key, hour, version) ==
  LET accept == version = revision \/ Broken = "stale"
      dest == IF Broken = "wrong" /\ slots[key] = 11 THEN 1 ELSE key
  IN
  /\ revision < 3 /\ slots[key] # 0 /\ slots[key] # hour
  /\ slots' = IF accept THEN [slots EXCEPT ![dest] = hour] ELSE slots
  /\ revision' = IF accept THEN revision + 1 ELSE revision
  /\ status' = IF ~accept THEN 409 ELSE IF hour = 0 THEN 204 ELSE 200
  /\ single' = (~accept \/ (slots'[key] = hour /\ \A k \in Keys \ {key} : slots'[k] = slots[k]))
  /\ reviewed' = (version = revision \/ (slots' = slots /\ revision' = revision))
  /\ UNCHANGED <<master,preserved,count,expected>>

Whole(hour) ==
  LET untouched == \A k \in Keys : slots[k] = master
      accept == untouched \/ Broken = "erase"
  IN
  /\ revision < 3 /\ master # 0 /\ hour # master
  /\ master' = IF accept THEN hour ELSE master
  /\ slots' = IF accept THEN [k \in Keys |-> hour] ELSE slots
  /\ revision' = IF accept THEN revision + 1 ELSE revision
  /\ status' = IF ~accept THEN 403 ELSE IF hour = 0 THEN 204 ELSE 200
  /\ preserved' = (untouched \/ slots' = slots)
  /\ UNCHANGED <<single,reviewed,count,expected>>

Window(key, fromHour, toHour) ==
  LET hour == slots[key]
      visible == hour > 0 /\ hour < toHour /\ hour + 1 > fromHour
  IN
  /\ fromHour < toHour
  /\ expected' = IF visible THEN 1 ELSE 0
  /\ count' = IF hour = 0 THEN (IF Broken = "resurrect" THEN 1 ELSE 0)
               ELSE IF ~(hour >= toHour \/ hour + 1 <= fromHour) THEN (IF Broken = "duplicate" /\ hour = 11 THEN 2 ELSE 1)
               ELSE IF Broken = "edge" /\ hour = toHour THEN 1 ELSE 0
  /\ UNCHANGED <<slots,master,preserved,revision,status,single,reviewed>>

Next ==
  \/ \E key \in Keys, hour \in {0,11}, version \in 0..2 : Edit(key,hour,version)
  \/ \E hour \in {0,10} : Whole(hour)
  \/ \E key \in Keys, start \in 8..11, finish \in 9..12 : Window(key,start,finish)

SingleSlot == single
Conditional == reviewed
KeepExceptions == preserved
HalfOpen == count = expected
====
