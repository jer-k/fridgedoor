--------------------------- MODULE DepartureWeb ------------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES revision, draft, phase, original, sent, row, shown, fresh
vars == <<revision, draft, phase, original, sent, row, shown, fresh>>
Empty == [revision |-> 0, id |-> 0]

Init ==
  /\ revision = 1
  /\ draft = 0
  /\ phase = "idle"
  /\ original = Empty
  /\ sent = Empty
  /\ row = 0
  /\ shown = FALSE
  /\ fresh = TRUE

Review ==
  /\ phase \in {"idle", "uncertain"}
  /\ draft' = revision
  /\ phase' = "idle"
  /\ UNCHANGED <<revision, original, sent, row, shown, fresh>>

Send ==
  /\ phase = "idle" /\ draft > 0
  /\ draft = revision \/ Broken = "skip-review"
  /\ phase' = "sending"
  /\ original' = [revision |-> draft, id |-> 1]
  /\ sent' = original'
  /\ fresh' = (draft = revision)
  /\ UNCHANGED <<revision, draft, row, shown>>

Lose ==
  /\ phase = "sending"
  /\ phase' = "uncertain"
  /\ UNCHANGED <<revision, draft, original, sent, row, shown, fresh>>

Retry ==
  /\ phase = "uncertain"
  /\ phase' = "sending"
  /\ sent' = IF Broken = "new-attempt" THEN [original EXCEPT !.id = 2] ELSE original
  /\ UNCHANGED <<revision, draft, original, row, shown, fresh>>

Finish ==
  /\ phase = "sending"
  /\ phase' = "idle"
  /\ draft' = 0
  /\ UNCHANGED <<revision, original, sent, row, shown, fresh>>

Refresh(rev, checklist) ==
  /\ revision' = rev
  /\ row' = checklist
  /\ shown' = (checklist > 0 /\ (rev = checklist \/ Broken = "match-by-id"))
  /\ UNCHANGED <<draft, phase, original, sent, fresh>>

Next ==
  \/ Review \/ Send \/ Lose \/ Retry \/ Finish
  \/ \E rev \in 1..2, checklist \in 0..2 : Refresh(rev, checklist)

SameAttempt == sent = original
FreshReview == fresh
MatchingRow == shown = (row > 0 /\ row = revision)
=============================================================================
