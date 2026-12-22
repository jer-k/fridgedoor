--------------------------- MODULE SharedListItems ---------------------------
EXTENDS Naturals, Sequences, FiniteSets
CONSTANT Broken
VARIABLES list, item, reads, publications, outcome, audit, signaled

vars == <<list, item, reads, publications, outcome, audit, signaled>>
Phones == {1, 2}
Empty == [live |-> FALSE, used |-> FALSE, text |-> "", checked |-> FALSE, version |-> 0]
Init ==
  /\ list = TRUE
  /\ item = Empty
  /\ reads = [p \in Phones |-> 0]
  /\ publications = 0
  /\ outcome = "initial"
  /\ audit = "ok"
  /\ signaled = <<0, 0>>

Add(text) ==
  /\ publications < 6
  /\ text \in {"milk", "tea"}
  /\ LET fresh == list /\ (~item.used \/ (Broken = "revive-item" /\ ~item.live))
         replay == list /\ item.live /\ text = "milk"
     IN /\ item' = IF fresh THEN
                     [live |-> TRUE, used |-> TRUE, text |-> text, checked |-> FALSE, version |-> 1]
                   ELSE item
        /\ outcome' = IF ~list THEN "missing" ELSE IF fresh \/ replay THEN "ok" ELSE "conflict"
        /\ audit' = IF fresh /\ item.used THEN "resurrected" ELSE "ok"
        /\ signaled' = <<IF fresh THEN 1 ELSE 0,
                         IF fresh \/ (replay /\ Broken = "publish-replay") THEN 1 ELSE 0>>
        /\ publications' = publications + signaled'[2]
  /\ (~item.used => text = "milk")
  /\ UNCHANGED <<list, reads>>

CreateList(amended) ==
  /\ publications < 6
  /\ LET revived == ~amended /\ ~list /\ Broken = "revive-list"
     IN /\ list' = (list \/ revived)
        /\ outcome' = IF ~amended /\ list' THEN "ok" ELSE "conflict"
        /\ audit' = IF revived THEN "list-resurrected" ELSE "ok"
        /\ signaled' = <<IF revived THEN 1 ELSE 0, IF revived THEN 1 ELSE 0>>
        /\ publications' = publications + signaled'[2]
  /\ UNCHANGED <<item, reads>>

Read(p) ==
  /\ item.live /\ list
  /\ reads' = [reads EXCEPT ![p] = item.version]
  /\ UNCHANGED <<list, item, publications, outcome, audit, signaled>>

Check(p, text, checked) ==
  /\ reads[p] > 0
  /\ <<text, checked>> \in {<<"milk", TRUE>>, <<"tea", FALSE>>}
  /\ LET admitted == list /\ item.live /\ (reads[p] = item.version \/ Broken = "stale-item")
         changed == admitted /\ (text /= item.text \/ checked /= item.checked)
     IN /\ item' = IF changed THEN [item EXCEPT !.text = text, !.checked = checked, !.version = @ + 1] ELSE item
        /\ outcome' = IF ~list \/ ~item.live THEN "missing" ELSE IF admitted THEN "ok" ELSE "conflict"
        /\ audit' = IF admitted /\ reads[p] /= item.version THEN "stale" ELSE "ok"
        /\ signaled' = <<IF changed THEN 1 ELSE 0, IF changed THEN 1 ELSE 0>>
        /\ publications' = publications + signaled'[2]
  /\ item.version < 3
  /\ UNCHANGED <<list, reads>>

DeleteItem(p) ==
  /\ reads[p] > 0
  /\ LET admitted == list /\ item.live /\ reads[p] = item.version
     IN /\ item' = IF admitted THEN [item EXCEPT !.live = FALSE] ELSE item
        /\ outcome' = IF ~list \/ ~item.live THEN "missing" ELSE IF admitted THEN "ok" ELSE "conflict"
        /\ signaled' = <<IF admitted THEN 1 ELSE 0, IF admitted THEN 1 ELSE 0>>
        /\ publications' = publications + signaled'[2]
  /\ audit' = "ok"
  /\ UNCHANGED <<list, reads>>

DeleteList ==
  /\ LET admitted == list /\ (~item.live \/ Broken = "delete-nonempty")
     IN /\ list' = (list /\ ~admitted)
        /\ outcome' = IF ~list THEN "missing" ELSE IF admitted THEN "ok" ELSE "conflict"
        /\ audit' = IF admitted /\ item.live THEN "lost" ELSE "ok"
        /\ signaled' = <<IF admitted THEN 1 ELSE 0, IF admitted THEN 1 ELSE 0>>
        /\ publications' = publications + signaled'[2]
  /\ UNCHANGED <<item, reads>>


Next ==
  \/ \E p \in Phones : Read(p)
  \/ \E p \in Phones : DeleteItem(p)
  \/ \E p \in Phones, text \in {"milk", "tea"}, checked \in BOOLEAN : Check(p, text, checked)
  \/ \E text \in {"milk", "tea"} : Add(text)
  \/ DeleteList
  \/ \E amended \in BOOLEAN : CreateList(amended)

CurrentVersion == audit /= "stale"
ReservedItem == audit /= "resurrected"
ReservedList == audit /= "list-resurrected"
EmptyDeletion == audit /= "lost"
OncePublished == signaled[1] = signaled[2]
=============================================================================
