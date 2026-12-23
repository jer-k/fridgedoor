---- MODULE ReminderWake ----
EXTENDS Naturals, FiniteSets

CONSTANT Broken
VARIABLES phase, appearance, seen, badRepeat, badRead, badDenied, dropped, beforeCover, droppedLate
vars == <<phase, appearance, seen, badRepeat, badRead, badDenied, dropped, beforeCover, droppedLate>>

Init == /\ phase = "awake"
        /\ appearance = 0
        /\ seen \in {{}, {0}}
        /\ beforeCover = TRUE
        /\ droppedLate = FALSE
        /\ badRepeat = FALSE
        /\ badRead = FALSE
        /\ badDenied = FALSE
        /\ dropped = FALSE

Dim == /\ phase # "covered"
       /\ (phase # "woken" \/ Broken # "no-redim")
       /\ phase' = "covered"
       /\ UNCHANGED <<appearance, seen, badRepeat, badRead, badDenied, dropped, beforeCover, droppedLate>>

Appear == /\ appearance < 2
          /\ appearance' = appearance + 1
          /\ beforeCover' \in BOOLEAN
          /\ seen' = IF phase = "covered" THEN seen ELSE seen \cup {appearance'}
          /\ UNCHANGED <<phase, badRepeat, badRead, badDenied, dropped, droppedLate>>

Poll(allowed, fresh) ==
    LET wake == (allowed \/ Broken = "wake-blocked") /\ (fresh \/ Broken = "wake-stale") /\
                (appearance \notin seen \/ Broken = "wake-repeat") /\
                (beforeCover \/ Broken # "drop-wake") /\ (~beforeCover \/ Broken # "old-threshold")
    IN /\ phase = "covered"
       /\ phase' = IF wake THEN "woken" ELSE phase
       /\ seen' = IF wake THEN seen \cup {appearance} ELSE seen
       /\ badRepeat' = (badRepeat \/ (wake /\ appearance \in seen))
       /\ badRead' = (badRead \/ (wake /\ ~fresh))
       /\ badDenied' = (badDenied \/ (wake /\ ~allowed))
       /\ dropped' = (dropped \/ (allowed /\ fresh /\ appearance \notin seen /\ ~beforeCover /\ ~wake))
       /\ droppedLate' = (droppedLate \/ (allowed /\ fresh /\ appearance \notin seen /\ beforeCover /\ ~wake))
       /\ UNCHANGED <<appearance, beforeCover>>

Next == Dim \/ Appear \/ \E allowed, fresh \in BOOLEAN : Poll(allowed, fresh)
Spec == Init /\ [][Next]_vars /\ WF_vars(Dim)

WakesAllowed == ~dropped
LateTimedWake == ~droppedLate
WakeOnce == ~badRepeat
FreshRead == ~badRead
AllowedOnly == ~badDenied
Redims == (phase = "woken") ~> (phase = "covered")
====
