---- MODULE AllowanceWeekly ----
EXTENDS Integers, Sequences

CONSTANTS Broken, Weeks
VARIABLES week, zone, scheduleZone, edits, rates, reviews, claimed, outcome, reviewOK

State == <<week, zone, scheduleZone, edits, rates, reviews, claimed, outcome, reviewOK>>
Dates == 1..Weeks
Devices == 1..2
NoReview == [effective |-> 0, edit |-> 0, zone |-> 0]
Init ==
  /\ week = 1 /\ zone = 1 /\ scheduleZone = 0
  /\ edits = <<>> /\ rates = [w \in Dates |-> -1]
  /\ reviews = [d \in Devices |-> NoReview]
  /\ claimed = {}
  /\ outcome = "" /\ reviewOK = TRUE

RECURSIVE RateFor(_, _)
RateFor(w, which) ==
  IF w = 0 THEN 0
  ELSE IF which[w] >= 0 THEN which[w] ELSE RateFor(w - 1, which)

ScheduleZone == IF scheduleZone = 0 THEN zone ELSE scheduleZone
CurrentReview == [effective |-> week + 1, edit |-> Len(edits), zone |-> ScheduleZone]
Candidates == {w \in Dates: w < week /\ RateFor(w, rates) > 0 /\ w \notin claimed}

Advance ==
  /\ week < Weeks /\ week' = week + 1
  /\ UNCHANGED <<zone, scheduleZone, edits, rates, reviews, claimed, outcome, reviewOK>>

ChangeZone ==
  /\ zone = 1 /\ zone' = 2
  /\ UNCHANGED <<week, scheduleZone, edits, rates, reviews, claimed, outcome, reviewOK>>

Observe(d) ==
  /\ reviews' = [reviews EXCEPT ![d] = CurrentReview]
  /\ UNCHANGED <<week, zone, scheduleZone, edits, rates, claimed, outcome, reviewOK>>

Save(d, amount) ==
  /\ Len(edits) < 3 /\ week < Weeks /\ reviews[d] # NoReview
  /\ LET seen == reviews[d]
         valid == seen = CurrentReview
         accept == valid \/ (Broken = "ignore-zone-lock" /\
                      seen.effective = CurrentReview.effective /\ seen.edit = CurrentReview.edit)
         target == IF Broken = "edit-open-week" THEN week ELSE week + 1
         newest == IF Len(edits) = 0 THEN 0 ELSE edits[Len(edits)].amount
     IN IF ~accept THEN
          /\ outcome' = "Conflict"
          /\ UNCHANGED <<edits, rates, scheduleZone, reviewOK>>
        ELSE IF newest = amount THEN
          /\ outcome' = "unchanged"
          /\ UNCHANGED <<edits, rates, scheduleZone, reviewOK>>
        ELSE
          /\ edits' = Append(edits, [week |-> week + 1, amount |-> amount])
          /\ rates' = [rates EXCEPT ![target] = amount]
          /\ scheduleZone' = seen.zone
          /\ reviewOK' = (reviewOK /\ valid)
          /\ outcome' = "saved"
  /\ UNCHANGED <<week, zone, reviews, claimed>>

Claim(w) ==
  /\ w \in Candidates
  /\ claimed' = claimed \cup {w}
  /\ UNCHANGED <<week, zone, scheduleZone, edits, rates, reviews, outcome, reviewOK>>

RECURSIVE ReviewedRate(_, _)
ReviewedRate(w, n) ==
  IF n = 0 THEN 0
  ELSE IF edits[n].week <= w THEN edits[n].amount ELSE ReviewedRate(w, n - 1)

WeeklyEarnings ==
  /\ \A w \in 1..(week - 1):
        /\ RateFor(w, rates) = ReviewedRate(w, Len(edits))
        /\ (w \in Candidates) = (ReviewedRate(w, Len(edits)) > 0 /\ w \notin claimed)
  /\ Candidates \subseteq 1..(week - 1)

WeeklyReview == reviewOK

Next ==
  \/ Advance \/ ChangeZone
  \/ \E d \in Devices: Observe(d)
  \/ \E d \in Devices, amount \in 0..2: Save(d, amount)
  \/ \E w \in Dates: Claim(w)

Spec == Init /\ [][Next]_State
====
