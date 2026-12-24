---------------------------- MODULE Mirror ----------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES a, b, epoch, rev, rejected, stale, accurate, stable

Init ==
  /\ a = 0 /\ b = 0 /\ epoch = 0 /\ rev = 0 /\ rejected = FALSE
  /\ stale = TRUE /\ accurate = TRUE /\ stable = TRUE

Modes == {"full", "delta", "metadata"}
Apply(mode, value, calendarOK, cursorOK) ==
  LET accept == (calendarOK \/ Broken = "calendar") /\ (cursorOK \/ Broken = "cursor")
      first == IF mode = "metadata" THEN a ELSE value
      other == IF mode = "full" THEN value ELSE b
      changed == first # a \/ other # b
  IN
  /\ epoch < 4
  /\ rejected' = ~accept
  /\ epoch' = IF accept THEN epoch + 1 ELSE epoch
  /\ a' = IF accept THEN first ELSE a
  /\ b' = CASE ~accept -> b
            [] mode = "delta" /\ Broken = "wipe" -> 0
            [] mode = "full" /\ value = 0 /\ Broken = "retain" -> b
            [] OTHER -> other
  /\ rev' = IF accept /\ (changed \/ Broken = "churn") THEN rev + 1 ELSE rev
  /\ stale' = ((calendarOK /\ cursorOK) \/ (rejected' /\ epoch' = epoch /\ rev' = rev /\ a' = a /\ b' = b))
  /\ accurate' = (~accept \/ (a' = first /\ b' = other))
  /\ stable' = ((rev' # rev) = (accept /\ changed))

Next ==
  \E mode \in Modes, value \in 0..2, c \in BOOLEAN, s \in BOOLEAN : Apply(mode,value,c,s)

RejectStale == stale
SnapshotAndDelta == accurate
ContentRevision == stable
====
