---- MODULE ReminderActions ----
EXTENDS Integers, FiniteSets

CONSTANTS Broken, Operations, End, SettingsWrites
VARIABLES revision, option, now, draft, review, receipts, latest, publications, returned,
          singleOK, replayOK, reviewOK, clockOK, settingsOK, publicationOK

State == <<revision, option, now, draft, review, receipts, latest, publications, returned,
           singleOK, replayOK, reviewOK, clockOK, settingsOK, publicationOK>>

Missing == -1
EmptyReview == [revision |-> 0, time |-> Missing]
EmptyReceipt == [version |-> 0, action |-> "", deadline |-> Missing]
Conflict == [version |-> -1, action |-> "", deadline |-> Missing]
Kind(op) == IF op = 1 THEN "snooze" ELSE "dismiss"

Init ==
  /\ revision = 0 /\ option = 0 /\ now = 0
  /\ draft = [op \in Operations |-> Missing]
  /\ review = [op \in Operations |-> EmptyReview]
  /\ receipts = [op \in Operations |-> EmptyReceipt]
  /\ latest = 0 /\ publications = 0 /\ returned = EmptyReceipt
  /\ singleOK = TRUE /\ replayOK = TRUE /\ reviewOK = TRUE /\ clockOK = TRUE /\ settingsOK = TRUE /\ publicationOK = TRUE

InLife(t) == t < End
Awake(t) == option # 2 \/ t < 3
Visible(t) ==
  IF latest = 0 THEN TRUE
  ELSE receipts[latest].action = "snooze" /\ receipts[latest].deadline <= t

Save(seen, value) ==
  /\ revision < SettingsWrites \/ value = option
  /\ seen <= revision
  /\ LET commit == seen = revision /\ (revision = 0 \/ option # value)
         replay == revision > 0 /\ seen >= revision - 1 /\ option = value
         saves == commit \/ (Broken = "overwrite-settings" /\ revision < SettingsWrites /\ ~replay)
         reply == IF saves THEN revision + 1 ELSE IF replay THEN revision ELSE -1
     IN /\ revision' = IF saves THEN revision + 1 ELSE revision
        /\ option' = IF saves THEN value ELSE option
        /\ publications' = publications + IF saves THEN 1 ELSE 0
        /\ settingsOK' = (settingsOK /\ reply = IF commit THEN revision + 1 ELSE IF replay THEN revision ELSE -1)
        /\ publicationOK' = (publicationOK /\ publications' - publications = IF saves THEN 1 ELSE 0)
  /\ UNCHANGED <<now, draft, review, receipts, latest, returned, singleOK, replayOK, reviewOK, clockOK>>

Tick ==
  /\ now < End
  /\ now' = now + 1
  /\ UNCHANGED <<revision, option, draft, review, receipts, latest, publications, returned,
                 singleOK, replayOK, reviewOK, clockOK, settingsOK, publicationOK>>

Capture(op) ==
  /\ option # 0 /\ Awake(now) /\ InLife(now) /\ Visible(now)
  /\ draft[op] = Missing
  /\ op # 3 \/ latest > 0
  /\ draft' = [draft EXCEPT ![op] = latest]
  /\ UNCHANGED <<revision, option, now, review, receipts, latest, publications, returned,
                 singleOK, replayOK, reviewOK, clockOK, settingsOK, publicationOK>>

Check(op) ==
  /\ draft[op] # Missing /\ receipts[op] = EmptyReceipt /\ review[op] = EmptyReview
  /\ option # 0 /\ Awake(now) /\ InLife(now) /\ Visible(now) /\ draft[op] = latest
  /\ review' = [review EXCEPT ![op] = [revision |-> revision, time |-> now]]
  /\ UNCHANGED <<revision, option, now, draft, receipts, latest, publications, returned,
                 singleOK, replayOK, reviewOK, clockOK, settingsOK, publicationOK>>

Deliver(op, changed) ==
  /\ draft[op] # Missing
  /\ ~changed \/ receipts[op] # EmptyReceipt
  /\ LET saved == receipts[op] # EmptyReceipt
         checked == review[op] # EmptyReview
         current == review[op].revision = revision /\ option # 0
         unique == draft[op] = latest
         commit == ~saved /\ checked
                   /\ (current \/ Broken = "skip-revision")
                   /\ (unique \/ Broken = "skip-version")
         deadline == IF Kind(op) = "dismiss" THEN Missing
                     ELSE (IF Broken = "pre-lock-clock" THEN review[op].time ELSE now) + 2
         receipt == [version |-> op, action |-> Kind(op), deadline |-> deadline]
     IN /\ latest' = IF commit THEN op ELSE latest
        /\ receipts' = IF commit THEN [receipts EXCEPT ![op] = receipt] ELSE receipts
        /\ returned' = IF commit THEN receipt
                         ELSE IF saved /\ (~changed \/ Broken = "accept-amended") /\ Broken # "discard-receipt"
                              THEN receipts[op] ELSE Conflict
        /\ publications' = publications + IF commit \/ (Broken = "notify-retry" /\ saved /\ publicationOK) THEN 1 ELSE 0
        /\ singleOK' = (singleOK /\ (commit => unique))
        /\ replayOK' = (replayOK /\ (saved => returned' = IF changed THEN Conflict ELSE receipts[op]))
        /\ reviewOK' = (reviewOK /\ (commit => checked /\ current))
        /\ clockOK' = (clockOK /\ (commit /\ Kind(op) = "snooze" => deadline = now + 2))
        /\ publicationOK' = (publicationOK /\ publications' - publications = IF commit THEN 1 ELSE 0)
  /\ review' = [review EXCEPT ![op] = EmptyReview]
  /\ UNCHANGED <<revision, option, now, draft, settingsOK>>

SingleWinner == singleOK
OriginalReceipt == replayOK
CurrentReview == reviewOK
ClockAtAdmission == clockOK
SettingsRevision == settingsOK
AtomicPublication == publicationOK

Next ==
  \/ Tick
  \/ \E seen \in 0..SettingsWrites, value \in 0..2: Save(seen, value)
  \/ \E op \in Operations: Capture(op) \/ Check(op) \/ (\E changed \in BOOLEAN: Deliver(op, changed))

Spec == Init /\ [][Next]_State
====
