# Task board

Tap the box before a chore to finish it or undo it. Use the adjacent Actions menu to
skip it. The Board view menu switches between member columns and time-of-day
sections.

## Sub-features

- `done-and-undo` checks the immediate update, pending write overlay, and refetched state.
- `skip` checks the menu action and its disabled box.
- `presets` switches the board in both directions.
- `overdue` checks visible Late and Missed markers and their available actions.

## Drive

Use the [task recipe setup](README.md) in Bash. Open the editable board. The
fixture delays completion writes by one second. Pause the clock before the
first tap so the overlay stays visible until you advance it.

```sh
open TaskBoardExample/editable
b clock install
board='/TaskBoardExample/TaskBoard[]'
mark='Mark Brush teeth done for Ada'
undo='Undo Brush teeth for Ada'
b expect --role checkbox --name "$mark" --enabled --attr aria-checked=false
b tap --role checkbox --name "$mark"
b expect --role checkbox --name "$undo" --disabled --attr aria-checked=true
done_seq=$(last ClickedDoneToggle)
l expect-entry "$done_seq" --message pressed=false --message slot.target.memberId=ada \
  --command 0.name=tasks/WriteCompletion --command 0.args.status=done \
  --command 0.args.timeZone=UTC --out done-entry.json
l expect-state --path "$board" --model pendingWrites.0.patchStatus=done \
  --model pendingWrites.0.target.taskId=teeth
snap done-pending
b clock run 1200
b expect --role checkbox --name "$undo" --enabled --attr aria-checked=true
l expect-state --path "$board" --model 'pendingWrites=[]'
snap done
```

Tap the checked box again. The board shows the unchecked state while the
undo request is pending, then restores access to the box.

```sh
b tap --role checkbox --name "$undo"
b expect --role checkbox --name "$mark" --disabled --attr aria-checked=false
l expect-entry "$(last ClickedDoneToggle)" --message pressed=true \
  --command 0.name=tasks/WriteCompletion --command 0.args.status=undo --out undo-entry.json
l expect-state --path "$board" --model pendingWrites.0.patchStatus=pending
snap undo-pending
b clock run 1200
b expect --role checkbox --name "$mark" --enabled
l expect-state --path "$board" --model 'pendingWrites=[]'
snap undone
```

Open Ada's Actions menu and tap Skip. The box is disabled and the row is
labelled Skipped after refresh.

```sh
b tap --role button --name 'Actions for Brush teeth for Ada'
b clock run 250
b expect --role menuitem --name Skip
b tap --role menuitem --name Skip
l expect-entry "$(last ReleasedTaskMenuTouch)" \
  --command 0.name=tasks/WriteCompletion --command 0.args.patchStatus=skipped --out skip-entry.json
l expect-state --path "$board" --model pendingWrites.0.patchStatus=skipped
b clock run 1200
b expect --role checkbox --name "$mark" --disabled
l expect-state --path "$board" --model 'pendingWrites=[]'
snap skipped
rg -F 'text: Skipped' "$(b run-dir)/skipped.aria.txt"
```

Switch to the time-of-day list and back. The menu button shows which preset is
selected and the Workbench parent records the requested view. The retained
log should show one completion result per write and one selection per menu choice.

```sh
b tap --role button --name 'Board view: By person'
b clock run 250
b tap --role menuitemradio --name 'By time of day'
b expect --role button --name 'Board view: By time of day'
b expect --role heading --name Morning
l expect-entry "$(last PickedBoardView)" --message viewId=by-time-of-day \
  --event RequestedView.viewId=by-time-of-day --out time-of-day-entry.json
l expect-state --path /TaskBoardExample --model viewId=by-time-of-day
snap by-time-of-day
b tap --role button --name 'Board view: By time of day'
b clock run 250
b tap --role menuitemradio --name 'By person'
b expect --role button --name 'Board view: By person'
b expect --role heading --name Ada
l expect-entry "$(last PickedBoardView)" --message viewId=by-person
l expect-state --path /TaskBoardExample --model viewId=by-person
snap by-person
jq -e '
  map(select(.path == "/TaskBoardExample/TaskBoard[]" and .tag == "Update") | .label) |
  (map(select(. == "ClickedDoneToggle")) | length) == 2 and
  (map(select(. == "ReleasedTaskMenuTouch")) | length) == 1 and
  (map(select(. == "SucceededWriteCompletion")) | length) == 3 and
  (map(select(. == "PickedBoardView")) | length) == 2
' "$(b run-dir)/by-person/entries.json"
cleanup
```

Open the Late and Missed Workbench case. The occurrence query is a static
snapshot and the board runs with a fixed clock. Laundry remains actionable.
Stretch has a disabled box and offers section moves in its Actions menu.

```sh
open TaskBoardExample/late-and-missed
b expect --role checkbox --name 'Mark Laundry done' --enabled
b expect --role checkbox --name 'Mark Stretch done' --disabled
b expect --role button --name 'Actions for Stretch' --enabled
l expect-state --path "$board" --props live=false --model now=1796119200000
snap overdue
rg -A 4 -F 'button "Laundry"' "$(b run-dir)/overdue.aria.txt" | rg -F 'Late'
rg -A 4 -F 'button "Stretch"' "$(b run-dir)/overdue.aria.txt" | rg -F 'Missed'
cleanup
```

## Section moves and settled order

Open `TaskBoardExample/settled-and-draggable` in phone portrait. Tap Ada's
Brush teeth Actions menu and pick Move to Sam. After the write, check that
Sam has the task. Check it off and capture the resulting order with a live
ARIA snapshot. The receipt includes the versioned order write and the
settled transition.

```sh
node "$verify/instance.ts" launch
node "$verify/instance.ts" doctor
b open TaskBoardExample/settled-and-draggable --bare --viewport 'phone portrait'
b tap --role button --name 'Actions for Brush teeth for Ada'
b expect --role menuitem --name 'Move to Sam'
snap move-menu
b tap --role menuitem --name 'Move to Sam'
b expect --role checkbox --name 'Mark Brush teeth done for Sam' --enabled
l expect-entry "$(last ReleasedTaskMenuTouch)" --command 0.name=tasks/WriteTaskOrder
b tap --role checkbox --name 'Mark Brush teeth done for Sam'
b expect --role checkbox --name 'Undo Brush teeth for Sam' --enabled
snap settled
cleanup
```
