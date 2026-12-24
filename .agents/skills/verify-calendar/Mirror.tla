---------------------------- MODULE Mirror ----------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES recovered, a, b, epoch, rev, rejected, stale, accurate, stable

Init ==
  /\ recovered = TRUE
  /\ a = 0 /\ b = 0 /\ epoch = 0 /\ rev = 0 /\ rejected = FALSE
  /\ stale = TRUE /\ accurate = TRUE /\ stable = TRUE

Modes == {"full", "delta", "metadata"}
Apply(mode, value, calendarOK, cursorOK) ==
  LET accept == (calendarOK \/ Broken = "calendar") /\ (cursorOK \/ Broken = "cursor")
      first == IF mode = "metadata" THEN a ELSE value
      other == IF mode = "full" THEN value ELSE b
      changed == first # a \/ other # b
  IN
  /\ epoch < 5
  /\ rejected' = ~accept
  /\ epoch' = IF accept THEN epoch + 1 ELSE epoch
  /\ a' = IF Broken = "skip" /\ accept /\ epoch > 1 /\ a = 0 /\ mode = "delta" THEN 0 ELSE IF accept THEN first ELSE a
  /\ recovered' = (accept /\ a = 0 /\ mode = "delta" => a' = value)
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
Reappears == recovered
====
