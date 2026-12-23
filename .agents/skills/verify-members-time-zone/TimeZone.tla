------------------------------ MODULE TimeZone -------------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES zone, version, notices, outcome, fresh, receipt, board, consistent,
          known, effective, choice, reviewed, safe
vars == <<zone, version, notices, outcome, fresh, receipt, board, consistent,
          known, effective, choice, reviewed, safe>>

Init ==
  /\ zone = "unset" /\ version = 0 /\ notices = 0 /\ outcome = "initial"
  /\ fresh = TRUE /\ receipt = TRUE /\ board = "idle" /\ consistent = TRUE
  /\ known = "unknown" /\ effective = "paused"
  /\ choice = "unset" /\ reviewed = 0 /\ safe = TRUE

Save(value, expected) ==
  LET same == value = zone
      repeat == same /\ (expected = version \/ expected + 1 = version)
      replay == repeat \/ (same /\ Broken = "accept-older")
      commit == ~replay /\ (expected = version \/ (~same /\ Broken = "stale-zone"))
  IN
  /\ (~commit \/ version < 3)
  /\ board = "idle" \/ Broken = "unguarded-board"
  /\ zone' = IF commit THEN value ELSE zone
  /\ version' = version + (IF commit THEN 1 ELSE 0)
  /\ notices' = notices + (IF commit THEN 1 ELSE 0)
  /\ outcome' = IF commit \/ replay THEN "ok" ELSE "Conflict"
  /\ fresh' = (~commit \/ expected = version)
  /\ receipt' = (~replay \/ repeat)
  /\ UNCHANGED <<board, consistent, known, effective, choice, reviewed, safe>>

Start(value) ==
  /\ board = "idle"
  /\ board' = IF zone \in {"unset", value} THEN value ELSE "idle"
  /\ outcome' = IF board' = "idle" THEN "HouseholdTimeZoneMismatch" ELSE "accepted"
  /\ UNCHANGED <<zone, version, notices, fresh, receipt, consistent, known, effective, choice, reviewed, safe>>

Finish ==
  /\ board # "idle"
  /\ consistent' = (zone \in {"unset", board})
  /\ board' = "idle"
  /\ UNCHANGED <<zone, version, notices, outcome, fresh, receipt, known, effective, choice, reviewed, safe>>

Read ==
  /\ known' = zone
  /\ effective' = IF zone = "unset" THEN "device" ELSE zone
  /\ UNCHANGED <<zone, version, notices, outcome, fresh, receipt, board, consistent, choice, reviewed, safe>>

ReadFailed ==
  /\ effective' = IF Broken = "use-device" THEN "device" ELSE effective
  /\ UNCHANGED <<zone, version, notices, outcome, fresh, receipt, board, consistent, known, choice, reviewed, safe>>

Choose(value) ==
  /\ choice' = value
  /\ reviewed' = version
  /\ UNCHANGED <<zone, version, notices, outcome, fresh, receipt, board, consistent, known, effective, safe>>

Keep ==
  /\ reviewed' = version
  /\ UNCHANGED <<zone, version, notices, outcome, fresh, receipt, board, consistent, known, effective, choice, safe>>

Send ==
  /\ reviewed = version \/ Broken = "skip-review"
  /\ safe' = (reviewed = version)
  /\ UNCHANGED <<zone, version, notices, outcome, fresh, receipt, board, consistent, known, effective, choice, reviewed>>

Zones == {"unset", "A", "B"}
Next ==
  \/ \E value \in Zones, expected \in 0..3 : Save(value, expected)
  \/ \E value \in {"A", "B"} : Start(value) \/ Choose(value)
  \/ Finish \/ Read \/ ReadFailed \/ Keep \/ Send

ZoneVersion == fresh
ExactRetry == receipt /\ notices = version
DependentZone == consistent
KnownZone == effective = CASE known = "unknown" -> "paused"
                              [] known = "unset" -> "device"
                              [] OTHER -> known
ReviewedChoice == safe
=============================================================================
