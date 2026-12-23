----------------------- MODULE DepartureCompletion ---------------------------
EXTENDS Naturals, Sequences
CONSTANT Broken
VARIABLES slot, checklist, version, transitions, history, receipt, late, outcome, returned, publications, committed, fault
vars == <<slot, checklist, version, transitions, history, receipt, late, outcome, returned, publications, committed, fault>>
Empty == [id |-> 0, observed |-> 0, status |-> "pending"]
Statuses == {"done", "pending"}
TaskStatuses == Statuses \cup {"skipped"}

Init ==
  /\ slot = "pending"
  /\ checklist = slot
  /\ version = 0
  /\ transitions = 0
  /\ history = <<"pending">>
  /\ receipt = Empty
  /\ late = FALSE
  /\ outcome = ""
  /\ returned = 0
  /\ publications = 0
  /\ committed = 0
  /\ fault = ""

Depart ==
  /\ late' = TRUE
  /\ UNCHANGED <<slot, checklist, version, transitions, history, receipt, outcome, returned,
                 publications, committed, fault>>

Task(status) ==
  /\ transitions < 3
  /\ slot' = status
  /\ checklist' = IF Broken = "separate-status" THEN checklist ELSE status
  /\ transitions' = transitions + (IF status /= slot THEN 1 ELSE 0)
  /\ version' = version + (IF status /= slot /\ Broken /= "keep-version" THEN 1 ELSE 0)
  /\ history' = IF status /= slot THEN Append(history, status) ELSE history
  /\ receipt' = IF status /= slot THEN Empty ELSE receipt
  /\ committed' = committed + (IF status /= slot THEN 1 ELSE 0)
  /\ publications' = publications + (IF status /= slot \/ Broken = "publish-noop" THEN 1 ELSE 0)
  /\ outcome' = "ok"
  /\ returned' = version'
  /\ UNCHANGED <<late, fault>>

Check(id, observed, status) ==
  LET exact == id = receipt.id /\ observed = receipt.observed /\ status = receipt.status
      rejected == id = receipt.id /\ ~exact
      stale == observed /= version
      prior == IF status = "done" THEN "pending" ELSE "done"
      eligible == ~late /\ ~rejected /\ slot = prior /\ transitions < 3 /\ history[observed + 1] = prior
      commit == eligible /\ (~stale \/ Broken = "ignore-slot-version")
      replay == exact \/ (Broken = "replay-changed" /\ rejected)
  IN
  /\ observed <= transitions
  /\ slot' = IF commit THEN status ELSE slot
  /\ checklist' = IF commit THEN status ELSE checklist
  /\ transitions' = transitions + (IF commit THEN 1 ELSE 0)
  /\ version' = version + (IF commit THEN 1 ELSE 0)
  /\ history' = IF commit THEN Append(history, status) ELSE history
  /\ receipt' = IF commit THEN [id |-> id, observed |-> observed, status |-> status] ELSE receipt
  /\ outcome' = IF commit \/ replay THEN "ok" ELSE "conflict"
  /\ returned' = IF outcome' = "ok" THEN version' ELSE 0
  /\ committed' = committed + (IF commit THEN 1 ELSE 0)
  /\ publications' = publications + (IF commit THEN 1 ELSE 0)
  /\ fault' = CASE commit /\ stale -> "stale" [] replay /\ ~exact -> "receipt" [] OTHER -> fault
  /\ UNCHANGED late

Next ==
  \/ Depart
  \/ \E status \in TaskStatuses : Task(status)
  \/ \E id \in 1..2, observed \in 0..3, status \in Statuses : Check(id, observed, status)

CanonicalStatus == checklist = slot
SlotVersion == version = transitions
CurrentObservation == fault /= "stale"
ExactCompletionReceipt == fault /= "receipt"
Bounded == publications <= 4
OncePublished == publications = committed
=============================================================================
