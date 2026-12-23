---- MODULE PairingStatusTimer ----
EXTENDS Integers

CONSTANT Broken
VARIABLES now, timer, visible, sentAt, refreshed, failed
State == <<now, timer, visible, sentAt, refreshed, failed>>

Expiry == 4
Init ==
  /\ now = 0 /\ timer = 6 /\ visible = TRUE
  /\ sentAt = -1 /\ refreshed = FALSE /\ failed = FALSE

Poll ==
  /\ sentAt = -1 /\ now < Expiry
  /\ sentAt' = now
  /\ UNCHANGED <<now, timer, visible, refreshed, failed>>

Receive ==
  /\ sentAt # -1 /\ ~refreshed
  /\ LET remaining == Expiry - sentAt
         elapsed == IF Broken = "uncorrected-status" THEN 0 ELSE now - sentAt
         usable == IF remaining > elapsed THEN remaining - elapsed ELSE 0
     IN /\ timer' = IF Broken = "fixed-timer" THEN timer ELSE now + usable
        /\ visible' = (visible /\ now < timer')
  /\ refreshed' = TRUE
  /\ UNCHANGED <<now, sentAt, failed>>

FailedPoll ==
  /\ refreshed /\ ~failed
  /\ failed' = TRUE
  /\ UNCHANGED <<now, timer, visible, sentAt, refreshed>>

Tick ==
  /\ now < 7 /\ now' = now + 1
  /\ visible' = (visible /\ now' < timer)
  /\ UNCHANGED <<timer, sentAt, refreshed, failed>>

Next == Poll \/ Receive \/ FailedPoll \/ Tick
StatusResynchronizesExpiry == (refreshed /\ now >= Expiry) => ~visible
Spec == Init /\ [][Next]_State
====
