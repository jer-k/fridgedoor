---- MODULE AllowanceDialog ----
EXTENDS Integers

CONSTANT Broken
VARIABLES view, draft, mode, serial, sent, displayed, uncertainty, written, original, freshOK

Empty == [mode |-> "", review |-> 0, id |-> 0]
State == <<view, draft, mode, serial, sent, displayed, uncertainty, written, original, freshOK>>
Init ==
  /\ view = 1 /\ draft = 0 /\ mode = "" /\ serial = 0
  /\ sent = Empty /\ displayed = 0 /\ uncertainty = FALSE /\ written = FALSE /\ original = Empty
  /\ freshOK = TRUE

Refetch(review) ==
  /\ view' = review
  /\ UNCHANGED <<draft, mode, serial, sent, displayed, uncertainty, written, original, freshOK>>

Open(kind) ==
  /\ draft = 0
  /\ mode' = kind /\ draft' = view
  /\ UNCHANGED <<view, serial, sent, displayed, uncertainty, written, original, freshOK>>

Confirm ==
  /\ draft # 0 /\ ~written /\ serial < 2
  /\ sent' = [mode |-> mode, review |-> IF Broken = "send-refetch" THEN view ELSE draft,
              id |-> IF Broken = "reuse-request" /\ serial > 0 THEN serial ELSE serial + 1]
  /\ displayed' = draft
  /\ serial' = serial + 1 /\ written' = TRUE
  /\ freshOK' = (freshOK /\ sent'.id # sent.id)
  /\ UNCHANGED <<view, draft, mode, uncertainty, original>>

Lose ==
  /\ written /\ ~uncertainty /\ draft # 0
  /\ uncertainty' = TRUE /\ original' = sent
  /\ UNCHANGED <<view, draft, mode, serial, sent, displayed, written, freshOK>>

Retry ==
  /\ uncertainty /\ draft # 0
  /\ sent' = IF Broken = "change-retry" THEN [sent EXCEPT !.id = 3] ELSE original
  /\ UNCHANGED <<view, draft, mode, serial, displayed, uncertainty, written, original, freshOK>>

Close ==
  /\ draft # 0
  /\ draft' = 0 /\ uncertainty' = FALSE /\ written' = FALSE
  /\ UNCHANGED <<view, mode, serial, sent, displayed, original, freshOK>>

DialogBindsReview == sent.review = displayed
DialogRetry == uncertainty => sent = original
FreshRequest == freshOK

Next ==
  \/ \E review \in 1..3: Refetch(review)
  \/ \E kind \in {"pay", "approve"}: Open(kind)
  \/ Confirm \/ Lose \/ Retry \/ Close

Spec == Init /\ [][Next]_State
====
