---- MODULE MealWrites ----
EXTENDS Integers, TLC
CONSTANT Broken
VARIABLES rows, reads, events, reply, versionOK, publicationOK
state == <<rows, reads, events, reply, versionOK, publicationOK>>
Devices == {"a", "b"}
Resources == {"dinner", "meal"}
Values(r) == IF r = "dinner" THEN 0..2 ELSE 1..2
Row(version, value, previous) == [v |-> version, value |-> value, prev |-> previous]

Init ==
  /\ rows = [r \in Resources |-> IF r = "dinner" THEN Row(0, 0, -1) ELSE Row(1, 1, 0)]
  /\ reads = [d \in Devices |-> [r \in Resources |-> -1]]
  /\ events = 0 /\ reply = -1 /\ versionOK = TRUE /\ publicationOK = TRUE

Read(d, r) ==
  /\ reads' = [reads EXCEPT ![d][r] = rows[r].v]
  /\ UNCHANGED <<rows, events, reply, versionOK, publicationOK>>

Write(d, r, value) ==
  /\ LET old == rows[r]
         seen == reads[d][r]
         current == seen = old.v
         replay == old.value = value /\ (current \/ seen = old.prev)
         allowed == current /\ ~replay
         saves == ~replay /\ (allowed \/ Broken = "stale-write")
     IN /\ seen >= 0
        /\ old.v < 3 \/ ~saves
        /\ rows' = IF saves THEN [rows EXCEPT ![r] = Row(old.v + 1, value, old.v)] ELSE rows
        /\ reply' = IF saves THEN old.v + 1 ELSE IF replay THEN old.v ELSE -1
        /\ events' = events + IF saves \/ (Broken = "publish-replay" /\ replay /\ publicationOK) THEN 1 ELSE 0
        /\ versionOK' = (versionOK /\ (saves => allowed))
        /\ publicationOK' = (publicationOK /\ events' - events = IF saves THEN 1 ELSE 0)
  /\ UNCHANGED reads

Next == \E d \in Devices, r \in Resources: Read(d, r) \/ (\E value \in Values(r): Write(d, r, value))
CurrentWrite == versionOK
WritePublication == publicationOK
Spec == Init /\ [][Next]_state
====
