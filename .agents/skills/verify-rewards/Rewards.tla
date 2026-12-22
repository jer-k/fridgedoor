---- MODULE Rewards ----
EXTENDS Integers, FiniteSets, Sequences

CONSTANTS MemberCount, SlotCount, RequestCount, Limit, Workload, Broken
VARIABLES ledger, reviews, goalReview, changes, outcome, returned, violations

vars == <<ledger, reviews, goalReview, changes, outcome, returned, violations>>
Members == 1..MemberCount
Slots == 1..SlotCount
Requests == 1..RequestCount
Versions == 0..Limit
Max(a, b) == IF a > b THEN a ELSE b
Total(values) ==
  IF Len(values) = 1 THEN values[1] ELSE values[1] + values[2]
Balance(earned, spent, version) ==
  [earned |-> earned, spent |-> spent, available |-> Max(earned - spent, 0),
   shortfall |-> Max(spent - earned, 0), version |-> version]
Member(inc, version) ==
  [live |-> TRUE, incarnation |-> inc, name |-> 1, goal |-> FALSE,
   goalVersion |-> version, balance |-> Balance(0, 0, version), terms |-> 0]
Catalog == [status |-> "active", name |-> 1, cost |-> 1, version |-> 0]
NoReview == [member |-> 0, incarnation |-> 0, name |-> 0, balance |-> 0,
             terms |-> 0, reward |-> Catalog]
NoGoal == [member |-> 0, version |-> 0, rewardVersion |-> 0, select |-> FALSE]
NoReceipt == [member |-> 0, incarnation |-> 0, memberName |-> 0, rewardName |-> 0,
               cost |-> 0, reviewed |-> 0, balance |-> Balance(0, 0, 0)]
Properties == {"review", "spend", "funds", "retry", "ledger", "incarnation", "atomic", "goal"}

\* MemberStore.create, TaskStore.createTask, RewardsStore.create. Fixture setup publications are excluded.
Init ==
  /\ ledger = [members |-> [m \in Members |-> Member(1, 0)],
                slots |-> [m \in Members |-> [s \in Slots |-> "pending"]],
                tasks |-> [s \in Slots |-> TRUE], reward |-> Catalog,
                receipts |-> [q \in Requests |-> NoReceipt]]
  /\ reviews = [q \in Requests |-> NoReview]
  /\ goalReview = NoGoal
  /\ changes = 0 /\ outcome = "none" /\ returned = NoReceipt /\ violations = {}

\* HouseholdChanges.notify registers one afterCommit callback for every modeled write.
Commit(next, result, receipt, faults) ==
  /\ changes < Limit
  /\ ledger' = next /\ changes' = changes + 1
  /\ outcome' = result /\ returned' = receipt
  /\ violations' = violations \cup faults
  /\ UNCHANGED <<reviews, goalReview>>

\* Typed store failures roll back the entire SQL transaction. Successful retries skip notify.
Respond(next, published, result, receipt, faults) ==
  /\ ledger' = next /\ changes' = published
  /\ outcome' = result /\ returned' = receipt
  /\ violations' = violations \cup faults
      \cup (IF <<next, published>> = <<ledger, changes>> THEN {} ELSE {"atomic"})
  /\ UNCHANGED <<reviews, goalReview>>

\* RewardsStore.getMember reads liveRecognition and sums receipts by incarnation.
Earned(rows, m) == Cardinality({s \in Slots : rows.slots[m][s] = "starred"})
Spent(rows, m) ==
  Total([q \in Requests |->
    LET receipt == rows.receipts[q] IN
    IF /\ receipt.member = m /\ receipt.incarnation = rows.members[m].incarnation
    THEN receipt.cost ELSE 0])
LiveBalance(rows, m, version) == Balance(Earned(rows, m), Spent(rows, m), version)

\* TaskStore.setRecognition and applyCompletion, including guarded, legacy and linked writes.
\* Completion earns unstarred credit. Skip and undo clear it. Re-starring creates a new review epoch.
Credit(m, s, status) ==
  LET old == ledger.slots[m][s]
      wasStarred == old = "starred"
      countsChanged == wasStarred /= (status = "starred")
      account == ledger.members[m]
      revised == [ledger EXCEPT !.slots[m][s] = status]
      bump == countsChanged /\ Broken /= "skip-revision"
      token == IF bump THEN account.balance.version + 1 ELSE account.balance.version
      next == [revised EXCEPT !.members[m].balance = LiveBalance(revised, m, token),
                               !.members[m].terms = @ + (IF countsChanged THEN 1 ELSE 0)]
  IN /\ account.live /\ ledger.tasks[s] /\ old /= status
     /\ (status \in {"done", "starred"} \/ Workload = "revision")
     /\ CASE status = "done" -> ~wasStarred
          [] status = "starred" -> old = "done"
          [] OTHER -> TRUE
     /\ Commit(next, "ok", NoReceipt, IF countsChanged /\ ~bump THEN {"review"} ELSE {})

\* TaskStore.setRecognition removing a star keeps the completion reviewable.
Unstar(m, s) ==
  LET account == ledger.members[m]
      revised == [ledger EXCEPT !.slots[m][s] = "done"]
      token == IF Broken = "reuse-version" THEN account.balance.version - 1
               ELSE account.balance.version + 1
  IN /\ Workload = "revision" /\ account.live /\ ledger.slots[m][s] = "starred"
     /\ Commit([revised EXCEPT !.members[m].balance = LiveBalance(revised, m, token),
                               !.members[m].terms = @ + 1], "ok", NoReceipt, {})

\* TaskStore.removeTask revises all affected accounts before deleting the task and cascading credit.
DeleteTask(s) ==
  LET revised == [ledger EXCEPT !.tasks[s] = FALSE,
                    !.slots = [m \in Members |-> [ledger.slots[m] EXCEPT ![s] = "pending"]]]
      accounts == [m \in Members |->
        LET a == ledger.members[m]
        IN IF ledger.slots[m][s] /= "starred" THEN a
           ELSE [a EXCEPT !.balance = LiveBalance(revised, m, a.balance.version + 1),
                          !.terms = @ + 1]]
  IN /\ Workload /= "spending" /\ ledger.tasks[s]
     /\ Commit([revised EXCEPT !.members = accounts], "ok", NoReceipt, {})

\* TaskStore.updateTask and reorder update assignment, which is not part of liveRecognition.
Reassign ==
  /\ Workload = "revision"
  /\ \E s \in Slots : ledger.tasks[s]
  /\ Commit(ledger, "ok", NoReceipt, {})

\* MemberStore.update invalidates spend reviews when the displayed name changes.
Rename(m) ==
  /\ Workload = "revision" /\ ledger.members[m].live /\ ledger.members[m].name = 1
  /\ Commit([ledger EXCEPT !.members[m].name = 2, !.members[m].balance.version = @ + 1],
            "ok", NoReceipt, {})

\* MemberStore.remove cascades reward accounts and recognition, preserving receipts in history.
DeleteMember(m) ==
  /\ Workload = "account" /\ ledger.members[m].live
  /\ Commit([ledger EXCEPT !.members[m].live = FALSE,
                           !.slots[m] = [s \in Slots |-> "pending"]], "ok", NoReceipt, {})

\* MemberStore.create allocates a new incarnation and an empty reward account.
Recreate(m) ==
  LET old == ledger.members[m]
      fresh == Member(old.incarnation + 1, old.balance.version + 1)
      next == IF Broken = "inherit-goal" THEN [fresh EXCEPT !.goal = old.goal] ELSE fresh
  IN /\ Workload = "account" /\ ~old.live
     /\ Commit([ledger EXCEPT !.members[m] = [next EXCEPT !.goalVersion = old.goalVersion + 1]],
               "ok", NoReceipt,
               IF next.goal \/ next.incarnation = old.incarnation \/ next.balance.version = old.balance.version
               THEN {"incarnation"} ELSE {})

\* RewardsStore.changeReward updates or permanently archives the reviewed catalog row.
CatalogWrite(status) ==
  LET old == ledger.reward
      next == [old EXCEPT !.status = status, !.version = @ + 1,
                   !.cost = IF status = "active" THEN 2 ELSE @,
                   !.name = IF status = "active" THEN 2 ELSE @]
  IN /\ Workload = "revision" /\ old.status = "active" /\ (status = "archived" \/ old.version = 0)
     /\ Commit([ledger EXCEPT !.reward = next], "ok", NoReceipt, {})

\* A device captures the values from RewardsStore.getMember and list and keeps its request ID.
Observe(q, m) ==
  LET a == ledger.members[m]
  IN /\ a.live /\ ledger.reward.status = "active" /\ reviews[q] = NoReview
     /\ IF q = 1 THEN TRUE ELSE reviews[q - 1] /= NoReview
     /\ reviews' = [reviews EXCEPT ![q] =
          [member |-> m, incarnation |-> a.incarnation, name |-> a.name,
           balance |-> a.balance.version, terms |-> a.terms, reward |-> ledger.reward]]
     /\ UNCHANGED <<ledger, goalReview, changes, outcome, returned, violations>>

\* RewardsStore.redeem looks up the durable receipt and checks the signature before live rows.
Deliver(q, amended) ==
  LET r == reviews[q]
      saved == ledger.receipts[q]
      m == r.member
  IN /\ r /= NoReview
     /\ IF saved /= NoReceipt THEN
           LET result == IF amended THEN "conflict"
                         ELSE IF Broken = "lose-retry" THEN "changed" ELSE "receipt"
               receipt == IF result = "receipt" THEN saved ELSE NoReceipt
           IN Respond(ledger, changes, result, receipt,
                IF <<result, receipt>> = (IF amended THEN <<"conflict", NoReceipt>> ELSE <<"receipt", saved>>)
                THEN {} ELSE {"retry"})
        ELSE
          LET a == ledger.members[m]
              reward == ledger.reward
              reviewCurrent == a.live /\ r.incarnation = a.incarnation /\ r.name = a.name
                               /\ r.terms = a.terms /\ r.reward = reward /\ reward.status = "active"
              sameReviewSpent == \E p \in Requests :
                  LET prior == ledger.receipts[p] IN
                  prior.member = m /\ prior.incarnation = a.incarnation /\ prior.reviewed = r.balance
              fresh == a.live /\ a.balance.version = r.balance
                       /\ reward.version = r.reward.version /\ reward.status = "active"
              enough == a.balance.available >= reward.cost
              spent == a.balance.spent + reward.cost
              token == a.balance.version + 1
              nextBalance == IF Broken = "wrong-balance" THEN [Balance(a.balance.earned, spent, token)
                                EXCEPT !.shortfall = @ + 1] ELSE Balance(a.balance.earned, spent, token)
              receipt == [member |-> m, incarnation |-> a.incarnation, memberName |-> a.name,
                          rewardName |-> reward.name, cost |-> reward.cost, reviewed |-> r.balance,
                          balance |-> nextBalance]
              next == [ledger EXCEPT !.receipts[q] = receipt, !.members[m].balance = nextBalance]
          IN /\ ~amended
             /\ IF fresh \/ (Broken = "double" /\ reviewCurrent /\ sameReviewSpent) THEN
                   IF enough \/ Broken = "overspend" THEN
                     Commit(next, "receipt", receipt,
                       (IF reviewCurrent THEN {} ELSE {"review"})
                       \cup (IF enough THEN {} ELSE {"funds"})
                       \cup (IF sameReviewSpent THEN {"spend"} ELSE {})
                       \cup (IF a.incarnation = r.incarnation THEN {} ELSE {"incarnation"})
                       \cup (IF next.members[m].goal = a.goal THEN {} ELSE {"goal"}))
                   ELSE Respond(ledger, changes, IF Broken = "bad-type" THEN "invalid"
                                               ELSE "insufficient", NoReceipt, {})
                ELSE Respond(ledger, IF Broken = "publish-rejection" /\ changes < Limit
                                     THEN changes + 1 ELSE changes, "changed", NoReceipt, {})

\* RewardsStore.getMember and list supply the versions for a goal selection or clear.
ObserveGoal(m, select) ==
  /\ Workload /= "spending" /\ goalReview = NoGoal /\ ledger.members[m].live
  /\ (~select \/ ledger.reward.status = "active")
  /\ goalReview' = [member |-> m, version |-> ledger.members[m].goalVersion,
                    rewardVersion |-> ledger.reward.version, select |-> select]
  /\ UNCHANGED <<ledger, reviews, changes, outcome, returned, violations>>

\* RewardsStore.setGoal checks the goal version, reward version and archived state before writing.
DeliverGoal ==
  LET g == goalReview IN
  /\ g /= NoGoal
  /\ LET a == ledger.members[g.member]
         eligible == ~g.select \/ (ledger.reward.status = "active" /\ ledger.reward.version = g.rewardVersion)
     IN IF ~a.live THEN Respond(ledger, changes, "not-found", NoReceipt, {})
        ELSE IF a.goalVersion /= g.version THEN Respond(ledger, changes, "conflict", NoReceipt, {})
        ELSE IF ~eligible /\ Broken /= "stale-goal" THEN Respond(ledger, changes, "changed", NoReceipt, {})
        ELSE IF a.goal = g.select THEN Respond(ledger, changes, "ok", NoReceipt, {})
        ELSE Commit([ledger EXCEPT !.members[g.member].goal = g.select,
                                   !.members[g.member].goalVersion = @ + 1],
                    "ok", NoReceipt, IF eligible /\ a.goalVersion = g.version THEN {} ELSE {"goal"})

\* A device discards its local goal review before reading RewardsStore.getMember again.
ReleaseGoal ==
  /\ goalReview /= NoGoal /\ goalReview' = NoGoal
  /\ UNCHANGED <<ledger, reviews, changes, outcome, returned, violations>>

\* Each choice interleaves a device observation or a whole store transaction.
Next ==
  \/ \E q \in Requests, m \in Members : Observe(q, m)
  \/ \E q \in Requests, amended \in BOOLEAN : Deliver(q, amended)
  \/ \E m \in Members, s \in Slots, status \in {"done", "starred", "skipped", "pending"} : Credit(m, s, status)
  \/ \E m \in Members, s \in Slots : Unstar(m, s)
  \/ \E s \in Slots : DeleteTask(s)
  \/ Reassign
  \/ \E m \in Members : Rename(m)
  \/ \E status \in {"active", "archived"} : CatalogWrite(status)
  \/ \E m \in Members : DeleteMember(m)
  \/ \E m \in Members : Recreate(m)
  \/ DeliverGoal
  \/ ReleaseGoal
  \/ \E m \in Members, select \in BOOLEAN : ObserveGoal(m, select)

Spec == Init /\ [][Next]_vars

BalanceType == [earned : 0..SlotCount, spent : 0..(2 * RequestCount),
                available : 0..SlotCount, shortfall : 0..(2 * RequestCount), version : Versions]
MemberType == [live : BOOLEAN, incarnation : 1..(Limit + 1), name : 1..2,
               goal : BOOLEAN, goalVersion : Versions, balance : BalanceType, terms : Versions]
CatalogType == [status : {"active", "archived"}, name : 1..2, cost : 1..2, version : Versions]
ReceiptType == [member : 0..MemberCount, incarnation : 0..(Limit + 1), memberName : 0..2,
                rewardName : 0..2, cost : 0..2, reviewed : Versions, balance : BalanceType]
TypeOK ==
  /\ ledger \in [members : [Members -> MemberType],
                   slots : [Members -> [Slots -> {"pending", "done", "starred", "skipped"}]],
                   tasks : [Slots -> BOOLEAN], reward : CatalogType, receipts : [Requests -> ReceiptType]]
  /\ reviews \in [Requests -> [member : 0..MemberCount, incarnation : 0..(Limit + 1), name : 0..2,
                                balance : Versions, terms : Versions, reward : CatalogType]]
  /\ goalReview \in [member : 0..MemberCount, version : Versions, rewardVersion : Versions, select : BOOLEAN]
  /\ changes \in Versions /\ violations \subseteq Properties
  /\ outcome \in {"none", "ok", "receipt", "conflict", "changed", "insufficient", "not-found"}
  /\ returned \in ReceiptType
ReviewBindsPurchase == "review" \notin violations
NoDoubleSpend == "spend" \notin violations
NoOverspend == "funds" \notin violations
RetryReturnsOriginal == "retry" \notin violations
BalanceMatchesLedger ==
  \A m \in Members :
    LET a == ledger.members[m] IN a.live => a.balance = LiveBalance(ledger, m, a.balance.version)
IncarnationsIsolated == "incarnation" \notin violations
RejectionsAreAtomic == "atomic" \notin violations
GoalBindsReview == "goal" \notin violations
====
