------------------------------- MODULE Members -------------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES version, reward, allowance, generation, writes, notices, blocked, outcome,
          fresh, intact, ordered, draft, rows
vars == <<version, reward, allowance, generation, writes, notices, blocked, outcome,
          fresh, intact, ordered, draft, rows>>

Init ==
  /\ version = 0 /\ reward = 0 /\ allowance = 0 /\ generation = 0
  /\ writes = 0 /\ notices = 0
  /\ blocked = FALSE /\ outcome = "initial"
  /\ fresh = TRUE /\ intact = TRUE /\ ordered = TRUE
  /\ draft = "closed" /\ rows = 0

Publish(committed) ==
  /\ writes' = writes + (IF committed THEN 1 ELSE 0)
  /\ notices' = IF committed THEN notices + 1
                   ELSE IF Broken = "publish-rejected" THEN writes + 1 ELSE notices
  /\ ordered' = ~(committed /\ Broken = "publish-rejected")

Create(fails) ==
  LET committed == version = 0 /\ ~fails IN
  /\ writes < 4
  /\ outcome' = IF version # 0 THEN "Conflict" ELSE IF fails THEN "failure" ELSE "ok"
  /\ version' = IF committed THEN writes + 1 ELSE version
  /\ reward' = IF committed \/ (version = 0 /\ fails /\ Broken = "partial-create")
                THEN writes + 1 ELSE reward
  /\ allowance' = IF committed THEN writes + 1 ELSE allowance
  /\ generation' = IF committed THEN writes + 1 ELSE generation
  /\ Publish(committed)
  /\ UNCHANGED <<blocked, fresh, intact, draft, rows>>

Edit(expected) ==
  LET committed == version # 0 /\ (expected = version \/ Broken = "stale-edit") IN
  /\ writes < 4
  /\ outcome' = IF committed THEN "ok" ELSE IF version = 0 THEN "NotFound" ELSE "Conflict"
  /\ version' = IF committed THEN writes + 1 ELSE version
  /\ fresh' = (~committed \/ expected = version)
  /\ Publish(committed)
  /\ UNCHANGED <<reward, allowance, generation, blocked, intact, draft, rows>>

Remove(expected) ==
  LET allowed == version # 0 /\ expected = version /\ ~blocked
      committed == version # 0 /\ expected = version /\ (~blocked \/ Broken = "bypass-block") IN
  /\ writes < 4
  /\ outcome' = IF allowed THEN "ok" ELSE IF version = 0 THEN "NotFound"
                 ELSE IF expected # version THEN "Conflict" ELSE "blocked"
  /\ version' = IF committed THEN 0 ELSE version
  /\ reward' = IF committed THEN 0 ELSE reward
  /\ allowance' = IF committed THEN 0 ELSE allowance
  /\ intact' = (allowed \/ version' = version)
  /\ Publish(committed)
  /\ UNCHANGED <<generation, blocked, fresh, draft, rows>>

Block(value) ==
  /\ version # 0
  /\ blocked' = value
  /\ UNCHANGED <<version, reward, allowance, generation, writes, notices, outcome, fresh, intact, ordered, draft, rows>>

WebLoaded ==
  /\ draft = "closed" /\ rows = 0
  /\ rows' = 1
  /\ UNCHANGED <<version, reward, allowance, generation, writes, notices, blocked, outcome, fresh, intact, ordered, draft>>

Open ==
  /\ draft = "closed" /\ rows = 0
  /\ draft' = "create"
  /\ UNCHANGED <<version, reward, allowance, generation, writes, notices, blocked, outcome, fresh, intact, ordered, rows>>

OpenEdit ==
  /\ draft = "closed" /\ rows = 1
  /\ draft' = "edit"
  /\ UNCHANGED <<version, reward, allowance, generation, writes, notices, blocked, outcome, fresh, intact, ordered, rows>>

FailedSave ==
  /\ draft \in {"create", "edit"}
  /\ UNCHANGED vars

LostCreate ==
  /\ draft = "create"
  /\ draft' = "create-uncertain"
  /\ rows' = 1
  /\ UNCHANGED <<version, reward, allowance, generation, writes, notices, blocked, outcome, fresh, intact, ordered>>

RetryCreate ==
  /\ draft = "create-uncertain"
  /\ rows' = IF Broken = "new-id" THEN 2 ELSE 1
  /\ draft' = "closed"
  /\ UNCHANGED <<version, reward, allowance, generation, writes, notices, blocked, outcome, fresh, intact, ordered>>

LostEdit ==
  /\ draft = "edit"
  /\ draft' = "edit-uncertain"
  /\ UNCHANGED <<version, reward, allowance, generation, writes, notices, blocked, outcome, fresh, intact, ordered, rows>>

RetryEdit ==
  /\ draft = "edit-uncertain"
  /\ draft' = "closed"
  /\ UNCHANGED <<version, reward, allowance, generation, writes, notices, blocked, outcome, fresh, intact, ordered, rows>>

LostRemoval ==
  /\ draft = "edit"
  /\ draft' = "remove-uncertain"
  /\ rows' = 0
  /\ UNCHANGED <<version, reward, allowance, generation, writes, notices, blocked, outcome, fresh, intact, ordered>>

RetryRemoval ==
  /\ draft = "remove-uncertain"
  /\ draft' = "closed"
  /\ UNCHANGED <<version, reward, allowance, generation, writes, notices, blocked, outcome, fresh, intact, ordered, rows>>

Next ==
  \/ \E fails \in BOOLEAN : Create(fails)
  \/ \E expected \in 1..4 : Edit(expected) \/ Remove(expected)
  \/ \E value \in BOOLEAN : Block(value)
  \/ WebLoaded \/ Open \/ OpenEdit \/ FailedSave
  \/ LostCreate \/ RetryCreate \/ LostEdit \/ RetryEdit \/ LostRemoval \/ RetryRemoval

ReviewedVersion == fresh
AtomicAccounts == IF version = 0 THEN reward = 0 /\ allowance = 0
                  ELSE reward = generation /\ allowance = generation /\ generation \in 1..version
RefusedRemoval == intact
CommittedPublication == notices = writes /\ ordered
MemberRecovery == /\ rows <= 1
                  /\ (draft \in {"edit", "create-uncertain", "edit-uncertain"} => rows = 1)
                  /\ (draft \in {"create", "remove-uncertain"} => rows = 0)
=============================================================================
