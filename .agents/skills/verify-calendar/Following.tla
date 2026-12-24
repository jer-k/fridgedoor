---------------------------- MODULE Following ----------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Broken
VARIABLES resized, moved, cancelled, boundary, earlier, later, translated, fresh
Keys == 1..4

Init ==
  /\ resized = 0
  /\ moved = 0 /\ cancelled = 0 /\ boundary = 0
  /\ earlier = 4 /\ later = 0 /\ translated = 0 /\ fresh = TRUE

Prepare(m, c) ==
  /\ moved = 0 /\ m # c
  /\ resized' = 1
  /\ moved' = m /\ cancelled' = c /\ earlier' = 3 /\ translated' = 1
  /\ UNCHANGED <<boundary,later,fresh>>

Split(k) ==
  LET live == Keys \ {cancelled}
      old == {i \in live : i < k}
      new == {i \in live : i >= k}
  IN
  /\ moved # 0 /\ boundary = 0 /\ k # cancelled
  /\ resized' = IF Broken = "truncate" /\ moved = k THEN 0 ELSE 1
  /\ boundary' = k
  /\ earlier' = Cardinality(old) + (IF Broken = "overlap" THEN 1 ELSE 0)
  /\ later' = Cardinality(new) + (IF Broken = "restore" /\ cancelled > k THEN 1 ELSE 0)
  /\ translated' = IF Broken = "discard" /\ moved >= k THEN 0 ELSE 1
  /\ fresh' = (k = 1 \/ Broken # "reuse")
  /\ UNCHANGED <<moved,cancelled>>

Next ==
  \/ \E m,c \in Keys : Prepare(m,c)
  \/ \E k \in Keys : Split(k)

NoOverlap == boundary > 0 => earlier = (boundary - 1) - (IF cancelled < boundary THEN 1 ELSE 0)
NoRevival == boundary > 0 => later = (5 - boundary) - (IF cancelled > boundary THEN 1 ELSE 0)
KeepMove == moved > 0 => translated = 1
DistinctUid == fresh
KeepEnd == moved > 0 => resized = 1
====
