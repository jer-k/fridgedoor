---- MODULE PairingLink ----
EXTENDS Integers, FiniteSets

CONSTANT Broken
VARIABLES rows, nextCode, now, waiting, issued, consumed, prefs, publications, observed, violation

Disks == 1..2
Proofs == 1..2
Codes == 1..3
Deadline == 2
Empty == [proof |-> 0, code |-> 0, link |-> 0, revision |-> 0, name |-> 0]
Idle == [code |-> 0, time |-> 0]
State == <<rows, nextCode, now, waiting, issued, consumed, prefs, publications, observed, violation>>

Init ==
  /\ rows = [d \in Disks |-> Empty]
  /\ nextCode = 1 /\ now = 0 /\ waiting = Idle
  /\ issued = [c \in Codes |-> 0] /\ consumed = {}
  /\ prefs = [d \in Disks |-> 0] /\ publications = 0
  /\ observed = "none" /\ violation = "none"

Start(d, p, rotate) ==
  /\ nextCode \in Codes
  /\ LET r == rows[d]
         owns == r.proof = p
         active == r.link # 0
         admit == IF rotate
                  THEN ~active /\ r.code # 0 /\ (owns \/ Broken = "wrong-proof")
                  ELSE r = Empty \/ (active /\ Broken = "overwrite-link")
     IN /\ rows' = IF admit THEN [rows EXCEPT ![d] = [Empty EXCEPT !.proof = p, !.code = nextCode]] ELSE rows
        /\ nextCode' = IF admit THEN nextCode + 1 ELSE nextCode
        /\ issued' = IF admit THEN [issued EXCEPT ![nextCode] = d] ELSE issued
        /\ observed' = IF admit \/ (r.code # 0 /\ ~owns /\ Broken = "leak-challenge")
                       THEN "code" ELSE "conflict"
        /\ violation' = IF violation # "none" THEN violation
                        ELSE IF active /\ admit THEN "active"
                        ELSE IF admit /\ rotate /\ ~owns THEN "proof"
                        ELSE IF ~admit /\ observed' = "code" THEN "private" ELSE "none"
  /\ UNCHANGED <<now, waiting, consumed, prefs, publications>>

Queue(c) ==
  /\ waiting = Idle
  /\ waiting' = [code |-> c, time |-> now]
  /\ UNCHANGED <<rows, nextCode, now, issued, consumed, prefs, publications, observed, violation>>

Approve(c, sampled) ==
  /\ LET matching == {d \in Disks: rows[d].code = c}
         correct == IF matching = {} THEN 0 ELSE CHOOSE d \in matching: TRUE
         live == (IF Broken = "pre-lock-clock" THEN sampled ELSE now) < Deadline
         target == IF Broken = "ignore-code" /\ correct = 0 /\ issued[c] # 0
                   THEN issued[c] ELSE correct
         admit == target # 0 /\ live
     IN /\ rows' = IF admit THEN [rows EXCEPT ![target] =
                     [@ EXCEPT !.code = 0, !.link = c, !.revision = 1, !.name = 1]] ELSE rows
        /\ consumed' = IF admit THEN consumed \cup {c} ELSE consumed
        /\ observed' = IF admit THEN "linked" ELSE "conflict"
        /\ violation' = IF violation # "none" THEN violation
                        ELSE IF admit /\ now >= Deadline THEN "expired"
                        ELSE IF admit /\ (correct # target \/ issued[c] # target \/ c \in consumed)
                             THEN "issued" ELSE "none"
  /\ waiting' = Idle
  /\ UNCHANGED <<nextCode, now, issued, prefs, publications>>

Review(d, l, v, pv, action) ==
  /\ issued[l] = d /\ v <= rows[d].revision + 1
  /\ action = "unlink" \/ prefs[d] < 2
  /\ LET r == rows[d]
         checked == r.link = l /\ r.revision = v
         accepts == checked \/ (Broken = "stale-review" /\ r.link # 0)
         changed == action = "edit" /\ prefs[d] = pv
         commit == accepts /\ (action = "unlink" \/ changed)
         persist == commit \/ (accepts /\ Broken = "partial-edit")
     IN /\ rows' = IF ~persist THEN rows ELSE IF action = "unlink"
                   THEN [rows EXCEPT ![d] = Empty]
                   ELSE [rows EXCEPT ![d].revision = v + 1, ![d].name = 2]
        /\ prefs' = IF commit /\ action = "edit"
                    THEN [prefs EXCEPT ![d] = pv + 1]
                    ELSE IF commit /\ Broken = "erase-prefs" THEN [prefs EXCEPT ![d] = 0]
                    ELSE prefs
        /\ publications' = publications + IF (commit /\ action = "edit") \/
                                              (~commit /\ Broken = "publish-rejection" /\ violation = "none")
                                           THEN 1 ELSE 0
        /\ observed' = IF commit THEN action ELSE "conflict"
        /\ violation' = IF violation # "none" THEN violation
                        ELSE IF commit /\ ~checked THEN "review"
                        ELSE IF ~commit /\ rows' # rows THEN "atomic"
                        ELSE IF action = "unlink" /\ prefs' # prefs THEN "prefs"
                        ELSE IF publications' - publications # (IF commit /\ action = "edit" THEN 1 ELSE 0)
                             THEN "publication" ELSE "none"
  /\ UNCHANGED <<nextCode, now, waiting, issued, consumed>>

Status(d, p) ==
  /\ LET r == rows[d]
         owned == r.proof = p
     IN /\ observed' = IF ~(owned \/ Broken = "read-wrong-proof") THEN "unlinked"
                        ELSE IF r.link # 0 THEN "linked"
                        ELSE IF r.code # 0 /\ now < Deadline THEN "pending" ELSE "unlinked"
        /\ violation' = IF violation = "none" /\ ~owned /\ observed' # "unlinked"
                        THEN "proof" ELSE violation
  /\ UNCHANGED <<rows, nextCode, now, waiting, issued, consumed, prefs, publications>>

Disconnect(d, p, l) ==
  /\ LET r == rows[d]
         admit == r.link = l /\ r.proof = p
     IN /\ rows' = IF admit THEN [rows EXCEPT ![d] = Empty] ELSE rows
        /\ observed' = IF admit THEN "unlink" ELSE "conflict"
  /\ UNCHANGED <<nextCode, now, waiting, issued, consumed, prefs, publications, violation>>

Cleanup ==
  /\ now = Deadline
  /\ rows' = [d \in Disks |-> IF rows[d].code # 0 THEN Empty ELSE rows[d]]
  /\ UNCHANGED <<nextCode, now, waiting, issued, consumed, prefs, publications, observed, violation>>

ApproveNow(c) == Approve(c, now)

Life ==
  \/ \E d \in Disks, p \in Proofs, rotate \in BOOLEAN: Start(d, p, rotate)
  \/ \E d \in Disks, p \in Proofs: Status(d, p)
  \/ \E d \in Disks, p \in Proofs, l \in Codes: Disconnect(d, p, l)
  \/ \E c \in Codes: ApproveNow(c)
  \/ \E d \in Disks, l \in Codes, v \in 1..2, pv \in 0..1, action \in {"unlink", "edit"}:
       Review(d, l, v, pv, action)

Expiry ==
  \/ Start(1, 1, FALSE)
  \/ /\ waiting # Idle /\ Approve(waiting.code, waiting.time)
  \/ Queue(1)
  \/ Cleanup
  \/ /\ now < Deadline /\ now' = now + 1
     /\ UNCHANGED <<rows, nextCode, waiting, issued, consumed, prefs, publications, observed, violation>>

IssuedOnce == violation # "issued"
LiveAtAdmission == violation # "expired"
ProofIsolation == violation # "proof"
PrivateChallenge == violation # "private"
ActiveLink == violation # "active"
CurrentReview == violation # "review"
AtomicPreferences == violation # "atomic"
PreservedPreferences == violation # "prefs"
Publication == violation # "publication"

LifeSpec == Init /\ [][Life]_State
ExpirySpec == Init /\ [][Expiry]_State
====
