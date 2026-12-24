---------------------------- MODULE Access ----------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES refused, a, b, generation, status, admitted, authorized, isolation, current

Init ==
  /\ refused = TRUE
  /\ a = FALSE /\ b = FALSE /\ generation = 0 /\ status = 0
  /\ admitted = FALSE /\ authorized = FALSE /\ isolation = TRUE /\ current = TRUE

Grant(which, enabled, admin, fresh, eligible) ==
  LET accept == (admin \/ Broken = "admin") /\ (fresh \/ Broken = "stale")
                /\ (~enabled \/ eligible \/ Broken = "ineligible")
      first == which = "a"
  IN
  /\ generation < 3
  /\ a' = IF accept /\ first THEN enabled ELSE IF Broken = "disable" /\ first /\ ~enabled THEN FALSE ELSE a
  /\ b' = IF accept /\ (~first \/ Broken = "leak") THEN enabled ELSE b
  /\ refused' = (accept \/ (a' = a /\ b' = b))
  /\ generation' = IF accept THEN generation + 1 ELSE generation
  /\ status' = IF accept THEN 200 ELSE IF ~fresh /\ admin THEN 409 ELSE 403
  /\ admitted' = accept
  /\ authorized' = (admin /\ (eligible \/ ~enabled))
  /\ isolation' = (IF first THEN b' = b ELSE a' = a)
  /\ current' = (~accept \/ fresh)

Publish(which, fresh, role, scope) ==
  LET enabled == IF which = "a" THEN a ELSE b
  IN
  /\ UNCHANGED <<refused,a,b,generation>>
  /\ admitted' = ((enabled \/ Broken = "bypass") /\ (fresh \/ Broken = "target")
                   /\ (role \/ Broken = "role") /\ (scope \/ Broken = "scope"))
  /\ status' = IF admitted' THEN 200 ELSE IF enabled /\ ~fresh THEN 409 ELSE 403
  /\ authorized' = (enabled /\ role /\ scope)
  /\ current' = (~admitted' \/ fresh) /\ isolation' = TRUE

Reconnect ==
  /\ refused' = TRUE
  /\ a' = IF Broken = "carry" THEN a ELSE FALSE
  /\ b' = FALSE /\ generation' = 0 /\ status' = 201
  /\ admitted' = FALSE /\ authorized' = FALSE /\ isolation' = TRUE /\ current' = TRUE

Next ==
  \/ \E which \in {"a","b"}, e \in BOOLEAN, m \in BOOLEAN, f \in BOOLEAN, r \in BOOLEAN : Grant(which,e,m,f,r)
  \/ \E which \in {"a","b"}, f \in BOOLEAN, r \in BOOLEAN, s \in BOOLEAN : Publish(which,f,r,s)
  \/ Reconnect

Permission == admitted => authorized
Isolated == isolation
ReviewedLink == current
Revoked == generation = 0 => ~a /\ ~b
NoRejectedMutation == refused
====
