-------------------------- MODULE SharedListDrafts ---------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES selected, draft, phase, sent, original, versions, toggle, shown, expectedDraft
vars == <<selected, draft, phase, sent, original, versions, toggle, shown, expectedDraft>>
Lists == {"a", "b"}
Kinds == {"add", "list", "aisle", "save", "copy", "remove"}
Blank == [kind |-> "", target |-> "", payload |-> "", id |-> 0]

Init ==
  /\ selected = "a"
  /\ draft = [l \in Lists |-> ""]
  /\ expectedDraft = draft
  /\ phase = "idle"
  /\ sent = Blank
  /\ original = Blank
  /\ versions = [l \in Lists |-> 1]
  /\ toggle = [target |-> "", item |-> "", version |-> 0]
  /\ shown = toggle

Type(text) ==
  /\ draft' = [draft EXCEPT ![selected] = text]
  /\ expectedDraft' = [expectedDraft EXCEPT ![selected] = text]
  /\ phase = "idle" \/ selected /= original.target
  /\ UNCHANGED <<selected, phase, sent, original, versions, toggle, shown>>

Switch(target) ==
  /\ selected' = target
  /\ draft' = IF Broken = "drop-draft" THEN [draft EXCEPT ![selected] = ""] ELSE draft
  /\ UNCHANGED <<phase, sent, original, versions, toggle, shown, expectedDraft>>

Send(kind, payload) ==
  /\ phase = "idle"
  /\ kind /= "add" \/ draft[selected] = payload
  /\ sent' = [kind |-> kind, target |-> selected, payload |-> payload, id |-> 1]
  /\ original' = sent'
  /\ phase' = "sending"
  /\ UNCHANGED <<selected, draft, versions, toggle, shown, expectedDraft>>

Lose ==
  /\ phase = "sending"
  /\ phase' = "uncertain"
  /\ UNCHANGED <<selected, draft, sent, original, versions, toggle, shown, expectedDraft>>

Retry ==
  /\ phase = "uncertain"
  /\ original.kind /= "add" \/ original.target = selected
  /\ sent' = IF Broken = "allocate-retry" THEN [original EXCEPT !.id = 2] ELSE original
  /\ phase' = "sending"
  /\ UNCHANGED <<selected, draft, original, versions, toggle, shown, expectedDraft>>

Finish(saved) ==
  /\ phase = (IF saved THEN "sending" ELSE "uncertain")
  /\ phase' = "idle"
  /\ expectedDraft' = IF original.kind = "add" THEN [expectedDraft EXCEPT ![original.target] = ""] ELSE expectedDraft
  /\ draft' = IF original.kind = "add" THEN [draft EXCEPT ![original.target] = ""] ELSE draft
  /\ UNCHANGED <<selected, sent, original, versions, toggle, shown>>

Refresh(target) ==
  /\ versions' = [versions EXCEPT ![target] = 2]
  /\ UNCHANGED <<selected, draft, phase, sent, original, toggle, shown, expectedDraft>>

Render ==
  /\ shown' = [target |-> selected, item |-> "milk", version |-> versions[selected]]
  /\ toggle' = [target |-> "", item |-> "", version |-> 0]
  /\ UNCHANGED <<selected, draft, phase, sent, original, versions, expectedDraft>>

Click ==
  /\ shown.target = selected
  /\ toggle' = IF Broken = "use-latest" THEN [shown EXCEPT !.version = versions[selected]] ELSE shown
  /\ UNCHANGED <<selected, draft, phase, sent, original, versions, shown, expectedDraft>>

Next ==
  \/ Lose \/ Retry \/ Render \/ Click
  \/ \E saved \in BOOLEAN : Finish(saved)
  \/ \E target \in Lists : Switch(target)
  \/ \E target \in Lists : Refresh(target)
  \/ \E payload \in {"tea", "bread"} : Type(payload)
  \/ \E kind \in Kinds, payload \in {"tea", "bread"} : Send(kind, payload)

SameAttempt == sent = original
KeepDraft == draft = expectedDraft
ShownToggle == toggle.target = "" \/ toggle = shown
=============================================================================
