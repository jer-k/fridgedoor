-------------------------- MODULE DepartureLinks -----------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Broken
VARIABLES plans, eventRev, travelRev, late, outcome, returned, publications, fault
vars == <<plans, eventRev, travelRev, late, outcome, returned, publications, fault>>
Events == {"a", "b"}
Empty == [version |-> 0, previous |-> 0, operation |-> "", live |-> FALSE, id |-> 0]
Active == {e \in Events : plans[e].live}

Init ==
  /\ plans = [e \in Events |-> Empty]
  /\ eventRev = 1
  /\ travelRev = 1
  /\ late = FALSE
  /\ outcome = ""
  /\ returned = 0
  /\ publications = 0
  /\ fault = ""

Depart ==
  /\ ~late
  /\ late' = TRUE
  /\ UNCHANGED <<plans, eventRev, travelRev, outcome, returned, publications, fault>>

Write(e, ev, tr, reviewed, operation) ==
  LET p == plans[e]
      current == ev = eventRev /\ tr = travelRev
      fresh == reviewed = p.version
      exact == p.version > 0 /\ reviewed = p.previous /\ p.operation = operation
      eligible == IF operation = "link" THEN ~late /\ Active = {} ELSE p.live
      replay == current /\ ~fresh /\ exact
      admit == current /\ fresh /\ eligible
      duplicate == Broken = "duplicate" /\ current /\ fresh /\ ~late /\ ~p.live
                   /\ Active /= {} /\ operation = "link"
      stale == Broken = "ignore-revision" /\ fresh /\ ~current /\ eligible
      changed == Broken = "accept-changed" /\ current /\ ~fresh /\ ~exact
                 /\ p.version > 0 /\ reviewed = p.previous
      expired == Broken = "use-old-clock" /\ current /\ fresh /\ late
                 /\ Active = {} /\ operation = "link"
      commit == admit \/ duplicate \/ stale \/ expired
  IN
  /\ p.version < 3 \/ ~fresh
  /\ plans' = IF commit THEN
      [plans EXCEPT ![e] = [version |-> p.version + 1, previous |-> reviewed,
        operation |-> operation, live |-> operation = "link",
        id |-> IF operation = "link" THEN p.version + 1 ELSE p.id]]
      ELSE plans
  /\ outcome' = IF commit \/ replay \/ changed THEN "ok" ELSE "conflict"
  /\ returned' = IF outcome' = "ok" THEN plans'[e].id ELSE 0
  /\ publications' = publications + (IF commit THEN 1 ELSE 0)
  /\ fault' = CASE commit /\ ~current -> "revision"
                    [] outcome' = "ok" /\ ~commit /\ ~replay -> "receipt"
                    [] commit /\ late /\ operation = "link" -> "time"
                    [] OTHER -> ""
  /\ UNCHANGED <<eventRev, travelRev, late>>

Next ==
  \/ Depart
  \/ \E e \in Events, ev \in 0..1, tr \in 0..1, reviewed \in 0..3,
       op \in {"link", "unlink", "changed"} :
       /\ op /= "changed" \/ reviewed /= plans[e].version
       /\ Write(e, ev, tr, reviewed, op)

UniqueSlot == Cardinality(Active) <= 1
ReviewedRevisions == fault /= "revision"
ExactLinkReceipt == fault /= "receipt"
BeforeLeaveBy == fault /= "time"
=============================================================================
