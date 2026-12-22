-------------------------- MODULE SharedListBatches --------------------------
EXTENDS Naturals, Sequences
CONSTANT Broken
VARIABLES rows, receipts, returned, attempt, duplicate, expected, replayKey, checked, used
vars == <<rows, receipts, returned, attempt, duplicate, expected, replayKey, checked, used>>

Entry(id, text) == [id |-> id, text |-> text]
Entries(k) ==
  CASE k = 1 -> <<Entry("a", "milk"), Entry("b", "tea")>>
    [] k = 2 -> <<Entry("c", "milk"), Entry("d", "soup")>>
    [] OTHER -> <<Entry("e", "bread"), Entry("a", "new")>>
Ids(s) == [i \in 1..Len(s) |-> s[i].id]
HasId(s, id) == \E i \in 1..Len(s) : s[i].id = id
HasActiveText(text) == \E i \in 1..Len(rows) : rows[i].text = text /\ rows[i].id \notin checked

Init ==
  /\ rows = <<>>
  /\ receipts = [k \in 1..2 |-> [added |-> <<>>, skipped |-> <<>>]]
  /\ returned = [added |-> <<>>, skipped |-> <<>>]
  /\ attempt = "initial"
  /\ duplicate = FALSE
  /\ expected = rows
  /\ replayKey = 0
  /\ checked = {}
  /\ used = {}

Send(k) ==
  /\ k \in 1..3
  /\ replayKey' = 0
  /\ IF k = 3 THEN
       /\ "a" \in used
       /\ rows' = IF Broken = "partial-batch" THEN
                     IF HasId(rows, "e") THEN rows ELSE Append(rows, Entries(k)[1])
                   ELSE rows
       /\ expected' = rows
       /\ attempt' = "conflict"
       /\ used' = IF Broken = "partial-batch" THEN used \cup {"e"} ELSE used
       /\ UNCHANGED <<receipts, returned, duplicate, checked>>
     ELSE
       /\ receipts[k].added = <<>>
       /\ LET entries == Entries(k)
              skip == HasActiveText(entries[1].text)
              omit == skip /\ Broken /= "ignore-active"
              kept == IF omit THEN <<entries[2]>> ELSE entries
          IN /\ rows' = rows \o (IF Broken = "reverse-batch" /\ Len(kept) = 2
                                    THEN <<kept[2], kept[1]>> ELSE kept)
             /\ receipts' = [receipts EXCEPT ![k] =
                  [added |-> Ids(kept), skipped |-> IF omit THEN <<entries[1].id>> ELSE <<>>]]
             /\ returned' = receipts'[k]
             /\ duplicate' = (skip /\ ~omit)
             /\ expected' = rows \o kept
             /\ used' = used \cup {kept[i].id : i \in 1..Len(kept)}
             /\ UNCHANGED checked
             /\ attempt' = "added"

RemoveFirst ==
  /\ Len(rows) > 0
  /\ rows' = Tail(rows)
  /\ expected' = rows'
  /\ attempt' = "removed"
  /\ UNCHANGED <<receipts, returned, duplicate, replayKey, checked, used>>

EditFirst ==
  /\ Len(rows) > 0 /\ rows[1].text /= "edited"
  /\ rows' = [rows EXCEPT ![1].text = "edited"]
  /\ expected' = rows'
  /\ attempt' = "edited"
  /\ UNCHANGED <<receipts, returned, duplicate, replayKey, checked, used>>

Replay(k, amended) ==
  /\ k \in 1..2 /\ receipts[k].added /= <<>>
  /\ replayKey' = k
  /\ attempt' = IF amended THEN "conflict" ELSE "replay"
  /\ returned' = IF amended THEN returned
                 ELSE IF Broken = "forget-receipt" /\ ~HasId(rows, receipts[k].added[1])
                      THEN [added |-> <<>>, skipped |-> <<>>] ELSE receipts[k]
  /\ expected' = rows
  /\ UNCHANGED <<rows, receipts, duplicate, checked, used>>

CheckFirst ==
  /\ Len(rows) > 0
  /\ checked' = checked \cup {rows[1].id}
  /\ UNCHANGED <<rows, receipts, returned, attempt, duplicate, expected, replayKey, used>>

Next == RemoveFirst \/ EditFirst \/ CheckFirst \/
        (\E k \in 1..3 : Send(k)) \/
        (\E k \in 1..2, amended \in BOOLEAN : Replay(k, amended))

OriginalReceipt == attempt /= "replay" \/ returned = receipts[replayKey]
AtomicOrder == rows = expected
SkipActive == ~duplicate
=============================================================================
