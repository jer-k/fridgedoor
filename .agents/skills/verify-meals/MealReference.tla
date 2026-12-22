---- MODULE MealReference ----
EXTENDS Integers
CONSTANT Broken
VARIABLES exists, linked, checking, outcome
state == <<exists, linked, checking, outcome>>
Init == /\ exists = TRUE /\ linked = FALSE /\ checking = -1 /\ outcome = "idle"

Check ==
  /\ outcome = "idle" /\ checking = -1
  /\ checking' = IF exists THEN 1 ELSE 0
  /\ UNCHANGED <<exists, linked, outcome>>

Delete ==
  /\ exists /\ ~linked
  /\ exists' = FALSE
  /\ UNCHANGED <<linked, checking, outcome>>

Link ==
  /\ checking >= 0
  /\ outcome' = IF exists THEN "saved"
                ELSE IF checking = 1 /\ Broken = "read-before-delete" THEN "defect" ELSE "missing"
  /\ linked' = exists
  /\ checking' = -1
  /\ UNCHANGED exists

Next == Check \/ Delete \/ Link
ResolvedReference == (linked => exists) /\ outcome # "defect"
Spec == Init /\ [][Next]_state
====
