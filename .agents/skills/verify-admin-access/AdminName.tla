------------------------------ MODULE AdminName ------------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES kind, saved, version, publications, outcome, returned,
          draft, reviewed, phase, sent, viewName, canSave, read,
          raced, receipt, fresh, retained, prompted

Names == {"A", "B", "C"}
Versions == 0..3
NoVersion == 4

Init ==
  /\ kind \in {"store", "web"}
  /\ saved = "" /\ version = 0 /\ publications = 0
  /\ outcome = "idle" /\ returned = NoVersion
  /\ draft = "" /\ reviewed = 0 /\ phase = "mount"
  /\ sent = NoVersion /\ viewName = "" /\ canSave = FALSE /\ read = FALSE
  /\ raced = FALSE /\ receipt = TRUE /\ fresh = TRUE /\ retained = TRUE /\ prompted = FALSE

StoreSave(n, v) ==
  LET commits == n # saved /\ version < 3 /\ (v = version \/ Broken = "ignore-version")
      exact == n = saved /\ v = version
      retry == n = saved /\ v + 1 = version
      accepts == exact \/ retry \/ (Broken = "old-receipt" /\ n = saved)
  IN
  /\ kind = "store"
  /\ version' = IF commits THEN version + 1 ELSE version
  /\ saved' = IF commits THEN n ELSE saved
  /\ publications' = IF commits THEN publications + 1 ELSE publications
  /\ outcome' = IF commits \/ accepts THEN "ok" ELSE "conflict"
  /\ returned' = IF outcome' = "ok" THEN version' ELSE NoVersion
  /\ raced' = (commits /\ v # version)
  /\ receipt' = (n # saved \/
     (outcome' = (IF exact \/ retry THEN "ok" ELSE "conflict") /\
      version' = version /\ publications' = publications))
  /\ UNCHANGED <<kind, draft, reviewed, phase, sent, viewName, canSave, read, fresh, retained, prompted>>

Writable(p, d, r, s, v) ==
  /\ d # "" /\ d # s
  /\ ((p \in {"edit", "failed"} /\ r = v) \/
      (Broken = "auto-review" /\ p = "review"))

WebState(p, n, v, d, r, sending, reading) ==
  /\ phase' = p /\ saved' = n /\ version' = v /\ draft' = d /\ reviewed' = r
  /\ sent' = sending /\ read' = reading
  /\ viewName' = IF p = "sign-in" THEN "" ELSE IF d = "" THEN n ELSE d
  /\ canSave' = Writable(p, d, r, n, v)
  /\ UNCHANGED <<kind, publications, outcome, returned, raced, receipt>>

Read(cause, n, v) ==
  LET d == IF draft = n THEN "" ELSE draft
      p == IF d # "" /\ reviewed # v THEN "review" ELSE "edit"
  IN
  /\ kind = "web"
  /\ IF cause = "mount" THEN phase = "mount" ELSE phase # "mount"
  /\ IF cause = "idle" THEN
       /\ WebState(phase, saved, version, draft, reviewed, NoVersion, Broken = "auto-read")
       /\ prompted' = read'
     ELSE
       /\ WebState(p, n, v, d, reviewed, NoVersion, TRUE)
       /\ prompted' = FALSE
  /\ retained' = (draft = "" \/ draft' = draft \/ (cause # "idle" /\ draft = n))
  /\ UNCHANGED fresh

Canceled ==
  /\ kind = "web" /\ phase = "mount"
  /\ WebState("sign-in", saved, version, draft, reviewed, NoVersion, TRUE)
  /\ UNCHANGED <<fresh, retained, prompted>>

Edit(n) ==
  /\ kind = "web" /\ phase \notin {"mount", "sign-in"}
  /\ WebState(IF phase = "failed" THEN "edit" ELSE phase, saved, version, n,
              IF draft = "" THEN version ELSE reviewed, NoVersion, FALSE)
  /\ UNCHANGED <<fresh, retained, prompted>>

Keep ==
  /\ kind = "web" /\ phase = "review"
  /\ WebState("edit", saved, version, draft, version, NoVersion, FALSE)
  /\ UNCHANGED <<fresh, retained, prompted>>

Discard ==
  /\ kind = "web" /\ phase \in {"edit", "review", "failed"}
  /\ WebState("edit", saved, version, "", reviewed, NoVersion, FALSE)
  /\ UNCHANGED <<fresh, retained, prompted>>

Submit(reply) ==
  LET sends == Writable(phase, draft, reviewed, saved, version)
      d == IF reply = "ok" \/ (reply = "failed" /\ Broken = "drop-draft") THEN "" ELSE draft
  IN
  /\ kind = "web" /\ phase \notin {"mount", "sign-in"}
  /\ ((sends /\ reply \in {"ok", "failed", "conflict"}) \/ (~sends /\ reply = "blocked"))
  /\ (reply # "ok" \/ version < 3)
  /\ IF ~sends THEN WebState(phase, saved, version, draft, reviewed, NoVersion, FALSE)
     ELSE IF reply = "ok" THEN WebState("edit", draft, version + 1, d, reviewed, version, FALSE)
     ELSE WebState(reply, saved, version, d, reviewed, version, FALSE)
  /\ fresh' = (~sends \/ (reviewed = version /\ phase # "review"))
  /\ retained' = (draft = "" \/ draft' = draft \/ reply = "ok")
  /\ UNCHANGED prompted

Next ==
  \/ \E n \in Names, v \in Versions : StoreSave(n, v)
  \/ \E c \in {"mount", "press", "idle"}, n \in Names \cup {""}, v \in Versions : Read(c, n, v)
  \/ Canceled \/ Keep \/ Discard
  \/ \E n \in Names : Edit(n)
  \/ \E reply \in {"ok", "failed", "conflict", "blocked"} : Submit(reply)

ConcurrentSaves == ~raced
ExactRetry == receipt
ReviewedVersion == fresh
DraftRetention == retained
ExplicitReads == ~prompted
=============================================================================
