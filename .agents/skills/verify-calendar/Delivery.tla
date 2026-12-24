---------------------------- MODULE Delivery ----------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES remote, mirror, inserts, status, safe, exact, blocked
vars == <<remote,mirror,inserts,status,safe,exact,blocked>>

Init ==
  /\ remote = 0 /\ mirror = 0 /\ inserts = 0 /\ status = 0
  /\ safe = TRUE /\ exact = TRUE /\ blocked = FALSE

Create(same, lost) ==
  LET new == remote = 0 \/ (Broken = "duplicate" /\ mirror = 0)
      accepts == new \/ same \/ Broken = "receipt"
  IN
  /\ remote \in 0..1 /\ inserts < 2 /\ (remote = 0 => same)
  /\ remote' = 1 /\ inserts' = IF new THEN inserts + 1 ELSE inserts
  /\ status' = IF lost THEN 502 ELSE IF accepts THEN 200 ELSE 409
  /\ mirror' = IF lost THEN mirror ELSE remote'
  /\ exact' = (status' # 200 \/ same)
  /\ blocked' = (lost \/ (blocked /\ ~accepts)) /\ UNCHANGED safe

Change(next, reviewed, lost) ==
  LET accepted == (reviewed = mirror \/ Broken = "version")
                  /\ (mirror = remote \/ Broken = "etag")
  IN
  /\ mirror \in 1..3 /\ remote \in 1..3
  /\ next \in {2,4} /\ (next = 4 \/ mirror = 1)
  /\ remote' = IF accepted THEN next ELSE remote
  /\ safe' = (remote' = remote \/ (reviewed = mirror /\ remote = mirror))
  /\ status' = IF ~accepted THEN 409 ELSE IF lost THEN 502 ELSE IF next = 4 THEN 204 ELSE 200
  /\ mirror' = IF reviewed # mirror \/ (accepted /\ lost) THEN mirror ELSE remote'
  /\ blocked' = ((accepted /\ lost /\ (Broken # "lost-delete" \/ next # 4)) \/ (~accepted /\ blocked))
  /\ UNCHANGED <<inserts,exact>>

Reject ==
  /\ blocked /\ status' = 403
  /\ blocked' = (Broken # "unlock")
  /\ UNCHANGED <<remote,mirror,inserts,safe,exact>>

Peer ==
  /\ remote \in 1..2 /\ remote' = 3
  /\ UNCHANGED <<mirror,inserts,status,safe,exact,blocked>>

Refresh ==
  /\ mirror # remote /\ Broken # "drop"
  /\ mirror' = remote /\ status' = 200 /\ UNCHANGED blocked
  /\ UNCHANGED <<remote,inserts,safe,exact>>

Next ==
  \/ \E same \in BOOLEAN, lost \in BOOLEAN : Create(same,lost)
  \/ \E next \in {2,4}, reviewed \in 1..3, lost \in BOOLEAN : Change(next,reviewed,lost)
  \/ Peer \/ Refresh \/ Reject

Spec == Init /\ [][Next]_vars /\ WF_vars(Refresh)
SingleInsert == inserts <= 1
MatchingReceipt == exact
NoLostUpdate == safe
RetainDraft == status = 403 => blocked
Converges == <>[](mirror = remote)
RetainUnknownRemoval == status = 502 /\ remote = 4 => blocked
====
