------------------------ MODULE DepartureLifecycle ---------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES revisions, link, exists, chore, version, reviewed, outcome, cleared, retained
vars == <<revisions, link, exists, chore, version, reviewed, outcome, cleared, retained>>
Kinds == {"event", "travel", "task", "member"}
Initial == [k \in Kinds |-> 1]
Live == exists /\ link = revisions

Init ==
  /\ revisions = Initial
  /\ link = Initial
  /\ exists = TRUE
  /\ chore = TRUE
  /\ version = 1
  /\ reviewed = 1
  /\ outcome = ""
  /\ cleared = FALSE
  /\ retained = TRUE

Edit(kind) ==
  /\ exists
  /\ revisions[kind] < 3
  /\ revisions' = [revisions EXCEPT ![kind] = @ + 1]
  /\ link' = IF Live /\ Broken = "follow-edit" THEN revisions' ELSE link
  /\ cleared' = TRUE
  /\ retained' = TRUE
  /\ UNCHANGED <<exists, chore, version, reviewed, outcome>>

Preserve(kind) ==
  /\ Live
  /\ revisions.task < 3
  /\ revisions' = IF kind = "reorder" THEN [revisions EXCEPT !.task = @ + 1] ELSE revisions
  /\ link' = IF Broken = "drop-preserved" THEN [link EXCEPT !.task = 0] ELSE revisions'
  /\ retained' = (link' = revisions')
  /\ UNCHANGED <<exists, chore, version, reviewed, outcome, cleared>>

Read ==
  /\ reviewed' = version
  /\ outcome' = ""
  /\ UNCHANGED <<revisions, link, exists, chore, version, cleared, retained>>

Add ==
  /\ exists /\ version = 1
  /\ version' = 2
  /\ link' = revisions
  /\ cleared' = FALSE
  /\ UNCHANGED <<revisions, exists, chore, reviewed, outcome, retained>>

Replace ==
  /\ exists /\ revisions.event < 3
  /\ outcome' = IF reviewed = version \/ Broken = "ignore-review" THEN
       IF reviewed = version THEN "ok" ELSE "lost-link"
     ELSE "conflict"
  /\ revisions' = IF outcome' = "conflict" THEN revisions ELSE [revisions EXCEPT !.event = @ + 1]
  /\ cleared' = (cleared \/ outcome' = "ok" \/ outcome' = "lost-link")
  /\ UNCHANGED <<link, exists, chore, version, reviewed, retained>>

Delete ==
  /\ exists
  /\ exists' = FALSE
  /\ link' = 0
  /\ chore' = (Broken /= "delete-chore")
  /\ UNCHANGED <<revisions, version, reviewed, outcome, cleared, retained>>

Next ==
  \/ Read \/ Add \/ Replace \/ Delete
  \/ \E kind \in Kinds : Edit(kind)
  \/ \E kind \in {"reorder", "feed"} : Preserve(kind)

Invalidated == ~cleared \/ ~Live
Preserved == retained
ChoreSurvives == chore /\ (exists \/ link = 0)
ReviewedReplacement == outcome /= "lost-link"
=============================================================================
