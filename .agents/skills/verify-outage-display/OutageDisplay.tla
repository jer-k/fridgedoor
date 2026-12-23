---- MODULE OutageDisplay ----
EXTENDS Integers, TLC

CONSTANT Broken
VARIABLES requested, reads, shown, notice
vars == <<requested, reads, shown, notice>>
Keys == 1..2
Sections == 1..2
Cold == [key |-> 0, time |-> 0, result |-> "loading"]
Rendered(rs, key) ==
  [i \in Sections |->
     IF rs[i].key # 0 /\
        (rs[i].key = key \/ Broken = "foreign") /\
        (rs[i].result \in {"success", "transient"} \/
          (rs[i].result = "permanent" /\ Broken = "permanent"))
     THEN rs[i].key ELSE 0]
Stale(rs, visible) == {i \in Sections : visible[i] # 0 /\ rs[i].result = "transient"}
Stamp(rs, visible) ==
  LET times == {rs[i].time : i \in Stale(rs, visible)} IN
  IF times = {} \/ Broken = "hidden" THEN 0
  ELSE CHOOSE t \in times :
    \A x \in times : IF Broken = "newest" THEN t >= x ELSE t <= x
Init ==
  /\ requested = 1
  /\ reads = [i \in Sections |-> Cold]
  /\ shown = [i \in Sections |-> 0]
  /\ notice = 0
Render(key, rs) ==
  /\ requested' = key
  /\ reads' = rs
  /\ shown' = Rendered(rs, key)
  /\ notice' =
    IF Broken = "stuck" /\ notice # 0 /\ \A i \in Sections : rs[i].result = "success"
    THEN notice ELSE Stamp(rs, shown')
Navigate == \E key \in Keys \ {requested}: Render(key, reads)
Succeed ==
  \E i \in Sections, t \in 1..2:
    Render(requested, [reads EXCEPT ![i] = [key |-> requested, time |-> t, result |-> "success"]])
Fail ==
  \E i \in Sections, outcome \in {"transient", "permanent"}:
    Render(requested, [reads EXCEPT ![i] =
      IF @.key = requested THEN [@ EXCEPT !.result = outcome]
      ELSE [Cold EXCEPT !.result = outcome]])
Next == Navigate \/ Succeed \/ Fail
Spec == Init /\ [][Next]_vars
RequestedContent == \A i \in Sections : shown[i] \in {0, requested}
PermanentHidden == \A i \in Sections : reads[i].result = "permanent" => shown[i] = 0
NoticeMatches == (notice # 0) = (Stale(reads, shown) # {})
Oldest == notice # 0 => \A i \in Stale(reads, shown) : notice <= reads[i].time
Recovered == (\A i \in Sections : reads[i].result = "success") => notice = 0
====
