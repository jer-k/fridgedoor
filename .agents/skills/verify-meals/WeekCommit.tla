---- MODULE WeekCommit ----
EXTENDS Integers, Sequences
CONSTANT Broken
VARIABLES current, peer, reviews, claim, stored, rows, outcome, events, restarted, faults
state == <<current, peer, reviews, claim, stored, rows, outcome, events, restarted, faults>>
Devices == {"a", "b"}
Fields == 1..11
(* Slots 1..7, recipe, list name, flat items, pantry. Pantry belongs to the
   review request and is substituted before comparing the other fields. *)
Stamp == [i \in Fields |-> 0]
Empty == <<>>
Sources == {1, 2, 3}
FirstSelection == <<2, 1>>
OtherSelections == {<<1, 2>>, <<3>>, <<4>>}
Init ==
  /\ current = Stamp /\ peer = "idle" /\ reviews = [d \in Devices |-> Empty]
  /\ claim = FALSE /\ stored = Empty /\ rows = Empty /\ outcome = Empty /\ events = 0
  /\ restarted = FALSE
  /\ faults = [name \in {"review", "receipt", "order", "selection", "rollback", "publish"} |-> FALSE]

Edit(field) ==
  /\ peer = "idle"
  /\ peer' = "edit"
  /\ current' = [current EXCEPT ![field] = 1]
  /\ UNCHANGED <<reviews, claim, stored, rows, outcome, events, restarted, faults>>

RemoveList ==
  /\ stored # Empty /\ peer # "deleted"
  /\ peer' = "deleted" /\ rows' = Empty
  /\ UNCHANGED <<current, reviews, claim, stored, outcome, events, restarted, faults>>

Review(d, pantry) ==
  /\ peer # "deleted" /\ stored = Empty
  /\ reviews' = [reviews EXCEPT ![d] = [current EXCEPT ![11] = pantry]]
  /\ UNCHANGED <<current, peer, claim, stored, rows, outcome, events, restarted, faults>>

Deliver(d, selected, pantry) ==
  /\ reviews[d] # Empty
  /\ LET request == [stamp |-> reviews[d], pantry |-> pantry, selected |-> selected]
         live == [current EXCEPT ![11] = pantry]
         fresh == request.stamp = live
         valid == \A i \in 1..Len(selected): selected[i] \in Sources /\ ~(selected[i] = 3 /\ pantry = 1)
         open == stored = Empty /\ ~claim
         accepted == open /\ (fresh \/ Broken = "skip-review") /\ (valid \/ Broken = "allow-excluded")
         appends == IF Broken = "reverse-lines" /\ Len(selected) = 2 THEN <<selected[2], selected[1]>> ELSE selected
         prior == stored # Empty
         replay == prior /\ stored.request = request
         rejected == open /\ ~accepted
     IN /\ outcome' = IF accepted THEN appends
                      ELSE IF prior /\ (replay \/ Broken = "accept-changed")
                              /\ (Broken # "lose-receipt" \/ (~restarted /\ peer # "deleted"))
                           THEN stored.result
                      ELSE Empty
        /\ claim' = (accepted \/ claim \/ (rejected /\ Broken = "strand-claim"))
        /\ stored' = IF accepted THEN [request |-> request, result |-> appends] ELSE stored
        /\ rows' = IF accepted THEN appends ELSE rows
        /\ events' = events + IF accepted \/ (replay /\ Broken = "publish-commit-retry" /\ ~faults.publish) THEN 1 ELSE 0
        /\ faults' = [review |-> faults.review \/ (accepted /\ ~fresh),
                      receipt |-> faults.receipt \/ (prior /\ outcome' # (IF replay THEN stored.result ELSE Empty)),
                      order |-> faults.order \/ (accepted /\ rows' # selected),
                      selection |-> faults.selection \/ (accepted /\ ~valid),
                      rollback |-> faults.rollback \/ (rejected /\ (claim' \/ rows' # rows)),
                      publish |-> faults.publish \/ (events' - events # IF accepted THEN 1 ELSE 0)]
  /\ UNCHANGED <<current, peer, reviews, restarted>>

Restart ==
  /\ stored # Empty /\ ~restarted /\ restarted' = TRUE
  /\ UNCHANGED <<current, peer, reviews, claim, stored, rows, outcome, events, faults>>

Next ==
  \/ \E field \in 1..10: Edit(field)
  \/ RemoveList \/ Restart
  \/ \E d \in Devices, pantry \in 0..1:
      Review(d, pantry) \/ (\E selected \in OtherSelections \cup {FirstSelection}: Deliver(d, selected, pantry))

ReviewedState == ~faults.review
OrderedLines == ~faults.order
DurableReceipt == ~faults.receipt
ReleasedClaim == ~faults.rollback
EligibleLines == ~faults.selection
CommitPublication == ~faults.publish /\ events <= 1
Spec == Init /\ [][Next]_state
====
