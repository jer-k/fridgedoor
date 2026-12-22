-------------------------- MODULE SharedListAisles ---------------------------
EXTENDS Integers
CONSTANT Broken
VARIABLES list, aisle, catalog, placement, assignment, itemVersion, nameVersion,
          item, outcome, unrelated, reviewed, reused
vars == <<list, aisle, catalog, placement, assignment, itemVersion, nameVersion,
          item, outcome, unrelated, reviewed, reused>>

Init ==
  /\ list = TRUE
  /\ aisle = "new"
  /\ catalog = 0
  /\ placement = FALSE
  /\ assignment = 0
  /\ itemVersion = 0
  /\ nameVersion = 0
  /\ item = TRUE
  /\ outcome = "initial"
  /\ unrelated = FALSE
  /\ reviewed = TRUE
  /\ reused = FALSE

CreateAisle(amended) ==
  /\ list /\ catalog < 4
  /\ LET fresh == ~amended /\
                  (aisle = "new" \/ (aisle = "deleted" /\ Broken = "revive-aisle"))
     IN /\ aisle' = IF fresh THEN "active" ELSE aisle
        /\ catalog' = IF fresh THEN catalog + 1 ELSE catalog
        /\ outcome' = IF fresh \/ (~amended /\ aisle = "active") THEN "ok" ELSE "conflict"
        /\ reused' = (reused \/ (fresh /\ aisle = "deleted"))
  /\ UNCHANGED <<list, placement, assignment, itemVersion, nameVersion, item, unrelated, reviewed>>

Place(target, token) ==
  /\ item /\ list /\ assignment < 2
  /\ LET same == token = assignment
         exists == ~target \/ aisle = "active"
         changed == same /\ exists /\ placement /= target
     IN /\ placement' = IF changed THEN target ELSE placement
        /\ assignment' = assignment + (IF changed THEN 1 ELSE 0)
        /\ outcome' = IF ~same THEN "conflict" ELSE IF ~exists THEN "missing" ELSE "ok"
        /\ unrelated' = (changed /\ Broken = "couple-revisions")
        /\ itemVersion' = itemVersion + (IF unrelated' THEN 1 ELSE 0)
  /\ UNCHANGED <<list, aisle, catalog, item, nameVersion, reviewed, reused>>

RemoveAisle ==
  /\ list /\ aisle = "active"
  /\ aisle' = "deleted"
  /\ catalog' = catalog + 1
  /\ placement' = (placement /\ Broken = "orphan-placement")
  /\ assignment' = assignment + (IF placement THEN 1 ELSE 0)
  /\ outcome' = "ok"
  /\ UNCHANGED <<list, itemVersion, nameVersion, item, unrelated, reviewed, reused>>

RenameList(token) ==
  /\ list /\ nameVersion < 1
  /\ nameVersion' = IF token = nameVersion THEN nameVersion + 1 ELSE nameVersion
  /\ outcome' = IF token = nameVersion THEN "ok" ELSE "conflict"
  /\ UNCHANGED <<list, aisle, catalog, placement, assignment, itemVersion, item, unrelated, reviewed, reused>>

CheckItem(token) ==
  /\ item /\ list /\ itemVersion < 2
  /\ itemVersion' = IF token = itemVersion THEN itemVersion + 1 ELSE itemVersion
  /\ outcome' = IF token = itemVersion THEN "ok" ELSE "conflict"
  /\ UNCHANGED <<list, aisle, catalog, placement, assignment, nameVersion, item, unrelated, reviewed, reused>>

RemoveItem ==
  /\ item /\ list
  /\ item' = FALSE
  /\ placement' = FALSE
  /\ assignment' = 0
  /\ outcome' = "ok"
  /\ UNCHANGED <<list, aisle, catalog, itemVersion, nameVersion, unrelated, reviewed, reused>>

RemoveList(token, reviewedCatalog) ==
  /\ list /\ ~item
  /\ LET review == (reviewedCatalog = catalog) \/ (reviewedCatalog = -1 /\ aisle /= "active")
         admitted == token = nameVersion /\ (review \/ Broken = "ignore-catalog")
     IN /\ list' = ~admitted
        /\ reviewed' = (~admitted \/ review)
        /\ outcome' = IF admitted THEN "ok" ELSE "conflict"
  /\ UNCHANGED <<aisle, catalog, placement, assignment, itemVersion, nameVersion, item, unrelated, reused>>

Next ==
  \/ \E amended \in BOOLEAN : CreateAisle(amended)
  \/ RemoveAisle \/ RemoveItem
  \/ \E target \in BOOLEAN, token \in 0..2 : Place(target, token)
  \/ \E token \in 0..1 : RenameList(token) \/ CheckItem(token) \/
                          (\E c \in {-1, 0, 1, 2} : RemoveList(token, c))

Flat == IF list /\ item THEN {"milk"} ELSE {}
Grouped == IF ~placement \/ aisle = "active" THEN Flat ELSE {}
CompletePlacement == Flat = Grouped
IndependentRevisions == ~unrelated
ReviewedDeletion == reviewed
ReservedAisle == ~reused
=============================================================================
