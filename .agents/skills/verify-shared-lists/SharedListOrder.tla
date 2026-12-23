--------------------------- MODULE SharedListOrder ---------------------------
EXTENDS Naturals, Sequences, FiniteSets
CONSTANT Broken
VARIABLES active, order, catalog, seen, result
vars == <<active, order, catalog, seen, result>>
Ids(s) == {s[i] : i \in 1..Len(s)}
Phones == {1, 2}
Orders == {<<"a", "b">>, <<"b", "a">>, <<"b", "b">>,
           <<"a", "b", "c">>, <<"c", "a", "b">>, <<"c", "b", "b">>}

Init ==
  /\ active = {"a", "b"}
  /\ order = <<"a", "b">>
  /\ catalog = 1
  /\ seen = [p \in Phones |-> 0]
  /\ result = "initial"

Read(p) ==
  /\ seen' = [seen EXCEPT ![p] = catalog]
  /\ UNCHANGED <<active, order, catalog, result>>

AppendAisle ==
  /\ "c" \notin active /\ catalog < 4
  /\ active' = active \cup {"c"}
  /\ order' = Append(order, "c")
  /\ catalog' = catalog + 1
  /\ result' = "ok"
  /\ UNCHANGED seen

Reorder(p, proposed) ==
  /\ catalog < 4
  /\ LET valid == Len(proposed) = Cardinality(active) /\ Ids(proposed) \subseteq active /\
                  (Broken = "omit-order-distinct" \/ Cardinality(Ids(proposed)) = Len(proposed))
         admitted == seen[p] = catalog /\ valid
     IN /\ result' = IF admitted THEN "ok" ELSE "conflict"
        /\ order' = IF admitted THEN proposed ELSE order
        /\ catalog' = IF admitted /\ proposed /= order THEN catalog + 1 ELSE catalog
  /\ UNCHANGED <<active, seen>>

Next == AppendAisle \/ (\E p \in Phones : Read(p)) \/
        (\E p \in Phones, proposed \in Orders : Reorder(p, proposed))

ExactAisleOrder == Ids(order) = active /\ Len(order) = Cardinality(active)
=============================================================================
