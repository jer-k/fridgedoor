------------------------- MODULE SharedListTemplates -------------------------
EXTENDS Sequences
CONSTANT Broken
VARIABLES source, template, saved, copy, copied, outcome, resurrected, copySnapshot, sourceSnapshot
vars == <<source, template, saved, copy, copied, outcome, resurrected, copySnapshot, sourceSnapshot>>

Init ==
  /\ source = <<"milk", "milk">>
  /\ template = "new"
  /\ saved = <<>>
  /\ copy = "new"
  /\ copied = <<>>
  /\ outcome = "initial"
  /\ resurrected = FALSE
  /\ copySnapshot = <<>>
  /\ sourceSnapshot = <<>>

EditSource ==
  /\ source = <<"milk", "milk">>
  /\ source' = <<"tea", "milk">>
  /\ UNCHANGED <<template, saved, copy, copied, outcome, resurrected, copySnapshot, sourceSnapshot>>

RemoveSource ==
  /\ source /= <<>>
  /\ source' = <<>>
  /\ UNCHANGED <<template, saved, copy, copied, outcome, resurrected, copySnapshot, sourceSnapshot>>

Save(amended) ==
  /\ LET fresh == ~amended /\ source /= <<>> /\
                    (template = "new" \/ (template = "deleted" /\ Broken = "revive-template"))
     IN /\ template' = IF fresh THEN "active" ELSE template
        /\ saved' = IF fresh THEN (IF Broken = "truncate-save" THEN Tail(source) ELSE source) ELSE saved
        /\ sourceSnapshot' = IF fresh THEN source ELSE sourceSnapshot
        /\ outcome' = IF fresh \/ (template = "active" /\ ~amended) THEN "ok"
                         ELSE IF template = "new" THEN "missing" ELSE "conflict"
        /\ resurrected' = (resurrected \/ (fresh /\ template = "deleted"))
  /\ UNCHANGED <<source, copy, copied, copySnapshot>>

Copy(amended) ==
  /\ LET fresh == copy = "new" /\ template = "active" /\ ~amended
     IN /\ copy' = IF fresh THEN "active" ELSE copy
        /\ copied' = IF fresh THEN (IF Broken = "live-source-copy" THEN source ELSE saved)
                      ELSE copied
        /\ outcome' = IF fresh \/ (copy = "active" /\ ~amended) THEN "ok"
                         ELSE IF copy = "new" THEN "missing" ELSE "conflict"
  /\ copySnapshot' = IF copy' /= copy THEN saved ELSE copySnapshot
  /\ UNCHANGED <<source, template, saved, resurrected, sourceSnapshot>>

DeleteTemplate ==
  /\ template = "active"
  /\ template' = "deleted"
  /\ outcome' = "ok"
  /\ UNCHANGED <<source, saved, copy, copied, resurrected, copySnapshot, sourceSnapshot>>

DeleteCopy ==
  /\ copy = "active"
  /\ copy' = "deleted"
  /\ outcome' = "ok"
  /\ UNCHANGED <<source, template, saved, copied, resurrected, copySnapshot, sourceSnapshot>>

Next == EditSource \/ RemoveSource \/ DeleteTemplate \/ DeleteCopy \/
        (\E amended \in BOOLEAN : Save(amended) \/ Copy(amended))

WholeSnapshot == saved = sourceSnapshot /\ (copy /= "active" \/ copied = copySnapshot)
ReservedTemplate == ~resurrected
=============================================================================
