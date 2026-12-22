---- MODULE AllowanceLedger ----
EXTENDS Integers, Sequences, FiniteSets

CONSTANTS Broken, Mode, Requests, Limit
VARIABLES entries, saved, captured, live, incarnation, revisions, pending, completions,
          balance, changes, lifecycleWrites, outcome, returned, reviewOK, lifetimeOK, retryOK

Ids == 1..Requests
Racing == Mode \in {"race", "redo"}
EmptyRequest == [kind |-> "", key |-> 0, version |-> 0, amount |-> 0, account |-> 0]
EmptyReceipt == [request |-> EmptyRequest, balance |-> 0, first |-> 0, last |-> 0]
State == <<entries, saved, captured, live, incarnation, revisions, pending, completions,
           balance, changes, lifecycleWrites, outcome, returned, reviewOK, lifetimeOK, retryOK>>

Init ==
  /\ entries = <<>>
  /\ saved = [i \in Ids |-> EmptyReceipt]
  /\ captured = [i \in Ids |-> EmptyRequest]
  /\ live = TRUE
  /\ incarnation = 1
  /\ revisions = 0
  /\ pending = {1, 2}
  /\ completions = [key \in 1..2 |-> 1]
  /\ balance = 0
  /\ changes = 0
  /\ lifecycleWrites = 0
  /\ outcome = ""
  /\ returned = EmptyReceipt
  /\ reviewOK = TRUE
  /\ lifetimeOK = TRUE
  /\ retryOK = TRUE

Indices == 1..Len(entries)
Claimed(key) == \E j \in Indices:
  entries[j].account = incarnation /\ entries[j].earning = key
Open(key) == live /\ key \in pending /\ ~Claimed(key)
Amount(key) == key
Tip(key) == \A j \in Indices: entries[j].prior # key
Earning(kind) == kind \in {"approve", "decline"}
Settlement(kind) == kind \in {"pay", "clear"}
Charge(kind) == IF kind = "clear" THEN -balance ELSE balance

Observe(i, kind, key) ==
  /\ i \in Ids /\ captured[i] = EmptyRequest
  /\ live
  /\ Mode = "credit" => CASE Earning(kind) -> kind = "approve" /\ key = 1
                          [] kind = "correct" -> key = 1 /\ Len(entries) >= 2
                          [] OTHER -> TRUE
  /\ CASE Earning(kind) -> Open(key) /\ (Mode # "history" \/ (key = 1 /\ kind = "decline"))
       [] Settlement(kind) -> key = 0 /\ Charge(kind) > 0 /\ Mode # "history"
       [] OTHER -> ~Racing /\ key \in Indices /\ entries[key].account = incarnation /\ Tip(key)
  /\ captured' = [captured EXCEPT ![i] = [
        kind |-> kind, key |-> key, account |-> incarnation,
        version |-> IF Earning(kind) THEN completions[key] ELSE revisions,
        amount |-> CASE Earning(kind) -> Amount(key)
                     [] Settlement(kind) -> Charge(kind)
                     [] OTHER -> entries[key].amount]]
  /\ UNCHANGED <<entries, saved, live, incarnation, revisions, pending, completions, balance,
                 changes, lifecycleWrites, outcome, returned, reviewOK, lifetimeOK, retryOK>>

Matches(r) ==
  /\ r.account = incarnation
  /\ IF Earning(r.kind) THEN r.version = completions[r.key] /\ r.amount = Amount(r.key)
     ELSE IF Settlement(r.kind) THEN r.amount = Charge(r.kind) /\ r.version = revisions
     ELSE TRUE

Authorized(r) ==
  /\ live
  /\ (Matches(r) \/ (Broken = "ignore-review" /\ r.account = incarnation /\ r.kind # "correct")
               \/ (Broken = "ignore-completion" /\ r.account = incarnation /\ Earning(r.kind) /\ r.version = 1))
  /\ CASE Earning(r.kind) -> r.key \in pending /\ (~Claimed(r.key) \/ Broken = "double-earning")
       [] Settlement(r.kind) -> Charge(r.kind) > 0
       [] OTHER -> r.key \in Indices /\ entries[r.key].account = incarnation /\ Tip(r.key)

NewEntry(amount, key, prior) == [amount |-> amount, earning |-> key, prior |-> prior, account |-> incarnation]

Drafts(r) ==
  CASE r.kind = "decline" ->
         IF Broken = "omit-offset" THEN <<NewEntry(r.amount, r.key, 0)>>
         ELSE <<NewEntry(r.amount, r.key, 0), NewEntry(-r.amount, 0, Len(entries) + 1)>>
    [] r.kind = "approve" -> <<NewEntry(r.amount, r.key, 0)>>
    [] r.kind = "pay" -> <<NewEntry(-r.amount, 0, 0)>>
    [] r.kind = "clear" -> <<NewEntry(r.amount, 0, 0)>>
    [] OTHER -> <<NewEntry(-entries[r.key].amount, 0, r.key)>>

RECURSIVE Total(_, _, _)
Total(es, n, account) ==
  IF n = 0 THEN 0 ELSE Total(es, n - 1, account)
    + (IF es[n].account = account THEN es[n].amount ELSE 0)

Commit(i, r) ==
  /\ entries' = entries \o Drafts(r)
  /\ balance' = balance + Total(Drafts(r), Len(Drafts(r)), incarnation)
  /\ returned' = [request |-> r, balance |-> balance' + (IF Broken = "wrong-receipt" THEN 1 ELSE 0),
                  first |-> Len(entries) + 1, last |-> Len(entries')]
  /\ saved' = [saved EXCEPT ![i] = returned']
  /\ revisions' = revisions + 1
  /\ changes' = changes + 1
  /\ outcome' = "receipt"
  /\ reviewOK' = (reviewOK /\ Matches(r))
  /\ UNCHANGED retryOK

Previous(i, r) ==
  /\ outcome' = IF r = saved[i].request /\ Broken # "lose-retry" THEN "receipt" ELSE "Conflict"
  /\ returned' = IF outcome' = "receipt" THEN saved[i] ELSE EmptyReceipt
  /\ retryOK' = (retryOK /\ (outcome' = "receipt" => r = saved[i].request)
                       /\ (r = saved[i].request => returned' = saved[i]))
  /\ UNCHANGED <<entries, saved, balance, revisions, changes, reviewOK>>

Reject ==
  /\ outcome' = IF live THEN "Conflict" ELSE "NotFound"
  /\ returned' = EmptyReceipt
  /\ changes' = IF Broken = "publish-rejection" /\ changes = revisions + lifecycleWrites
                THEN changes + 1 ELSE changes
  /\ UNCHANGED <<entries, saved, balance, revisions, reviewOK, retryOK>>

Deliver(i, amended) ==
  /\ i \in Ids /\ captured[i] # EmptyRequest
  /\ LET original == captured[i]
         r == IF amended THEN [original EXCEPT !.version = 9] ELSE original
     IN IF saved[i] # EmptyReceipt THEN Previous(i, r)
        ELSE IF Authorized(r) THEN Commit(i, r) ELSE Reject
  /\ UNCHANGED <<captured, live, incarnation, pending, completions, lifecycleWrites, lifetimeOK>>

Remove ==
  /\ Racing /\ live /\ incarnation = 1
  /\ LET safe == balance = 0 /\ \A key \in pending: ~Open(key)
         allowed == safe \/ Broken = "remove-unsettled"
     IN /\ live' = ~allowed
        /\ lifetimeOK' = (lifetimeOK /\ (allowed => safe))
        /\ lifecycleWrites' = lifecycleWrites + (IF allowed THEN 1 ELSE 0)
        /\ changes' = changes + (IF allowed THEN 1 ELSE 0)
        /\ outcome' = IF allowed THEN "removed" ELSE "AllowanceReviewRequired"
        /\ balance' = IF allowed THEN 0 ELSE balance
  /\ returned' = EmptyReceipt
  /\ UNCHANGED <<entries, saved, captured, incarnation, revisions, pending, completions, reviewOK, retryOK>>

Recreate ==
  /\ Racing /\ ~live /\ incarnation = 1
  /\ live' = TRUE /\ incarnation' = 2 /\ pending' = {} /\ balance' = 0
  /\ lifecycleWrites' = lifecycleWrites + 1 /\ changes' = changes + 1
  /\ UNCHANGED <<entries, saved, captured, revisions, completions, outcome, returned, reviewOK, lifetimeOK, retryOK>>

Undo(key) ==
  /\ Racing /\ live /\ key \in pending
  /\ pending' = pending \ {key}
  /\ lifecycleWrites' = lifecycleWrites + 1 /\ changes' = changes + 1
  /\ UNCHANGED <<entries, saved, captured, live, incarnation, revisions, completions, balance, outcome,
                 returned, reviewOK, lifetimeOK, retryOK>>

\* Completing the slot again restores the pending earning under a new completion version.
Redo(key) ==
  /\ Mode = "redo" /\ live /\ incarnation = 1
  /\ key \notin pending /\ completions[key] = 1
  /\ pending' = pending \cup {key}
  /\ completions' = [completions EXCEPT ![key] = 2]
  /\ lifecycleWrites' = lifecycleWrites + 1 /\ changes' = changes + 1
  /\ UNCHANGED <<entries, saved, captured, live, incarnation, revisions, balance, outcome,
                 returned, reviewOK, lifetimeOK, retryOK>>

Next ==
  \/ \E i \in Ids, kind \in {"approve", "decline", "pay", "clear", "correct"}, key \in 0..Limit:
       Observe(i, kind, key)
  \/ \E i \in Ids, amended \in BOOLEAN: Deliver(i, amended)
  \/ Remove \/ Recreate
  \/ \E key \in 1..2: Undo(key) \/ Redo(key)

Spec == Init /\ [][Next]_State

Balances ==
  /\ balance = (IF live THEN Total(entries, Len(entries), incarnation) ELSE 0)
  /\ \A i \in Ids: saved[i] # EmptyReceipt =>
        saved[i].balance = Total(entries, saved[i].last, saved[i].request.account)

EarningOnce ==
  \A a, b \in Indices:
    (a # b /\ entries[a].account = entries[b].account /\ entries[a].earning # 0)
      => entries[a].earning # entries[b].earning

ReviewedPosting == reviewOK
OriginalReceipt == retryOK

RECURSIVE ChainTotal(_)
ChainTotal(j) ==
  LET next == {k \in (j + 1)..Len(entries): entries[k].prior = j}
  IN entries[j].amount + (IF next = {} THEN 0 ELSE ChainTotal(CHOOSE k \in next: TRUE))

LinkedAdjustments ==
  /\ \A j \in Indices: entries[j].prior = 0 =>
        ChainTotal(j) \in {0, entries[j].amount}
  /\ \A i \in Ids: saved[i].request.kind = "decline" =>
        LET first == saved[i].first
            last == saved[i].last
        IN /\ last = first + 1
           /\ entries[last].prior = first
  /\ \A j \in Indices: entries[j].prior # 0 =>
        LET p == entries[j].prior
        IN /\ p \in 1..(j - 1)
           /\ entries[p].account = entries[j].account
           /\ entries[p].amount = -entries[j].amount
           /\ \A k \in Indices: entries[k].prior = p => k = j

SafeLifetimes ==
  /\ lifetimeOK
  /\ (incarnation = 2 => pending = {})

AtomicPublication ==
  changes = Cardinality({i \in Ids: saved[i] # EmptyReceipt}) + lifecycleWrites

====
