# Saved task view editor

Use Add view to create a household board view. Limit it to unassigned
tasks, then edit the active view and delete it. The board returns to By person.

## Sub-features

- `empty-members` rejects a filter with no members and no unassigned tasks.
- `up-for-grabs` saves a view containing only unassigned tasks and selects it.
- `discard` asks before Escape loses an edited name.
- `fallback` removes the active view and selects the first preset.

## Drive

Use the [task recipe setup](README.md) in Bash. With Only selected members
checked and no members selected, turn off Include unassigned tasks. The
editor shows an error and issues no write.

```sh
open TaskBoardExample/editable
view_editor='/TaskBoardExample/TaskBoard[]/TaskViewEditor[]'
b tap --role button --name 'Board view: By person'
b tap --role menuitem --name 'Add view'
b expect --role dialog --name 'Add view'
b fill --role textbox --name 'View name' --value 'Unclaimed chores'
b tap --role checkbox --name 'Only selected members'
b tap --role checkbox --name 'Include unassigned tasks'
b tap --role button --name 'Save view'
b expect --role alert --name '' --text 'Choose at least one member or include unassigned tasks.'
l expect-entry "$(last ToggledVisibility)" --message name=includeUnassigned
l expect-state --path "$view_editor" --model 'filter.members=[]' --model filter.includeUnassigned=false
l entry "$(last SubmittedView)" --json --out empty-entry.json | jq -e '.commands == []'
snap empty-filter
```

Restore Include unassigned tasks and save. Check the exact member filter
on the Command and the Created event. The new view is selected and Ada's
assigned work is absent.

```sh
b tap --role checkbox --name 'Include unassigned tasks'
b tap --role button --name 'Save view'
b expect --role dialog --name 'Add view' --absent
b expect --role button --name 'Board view: Unclaimed chores'
b expect --role heading --name 'Up for Grabs'
b expect --role button --name 'Bring in the mail'
b expect --role heading --name Ada --absent
l expect-entry "$(last SubmittedView)" --message _tag=SubmittedView \
  --command 0.name=tasks/SaveView --command 0.args.original=null \
  --command '0.args.details.filter={"members":[],"includeUnassigned":true,"partsOfDay":null,"showCompleted":true,"showSkipped":true}' \
  --out save-entry.json
l expect-entry "$(last SucceededSaveView)" --event Created.viewId=created-view-2
l expect-state --path /TaskBoardExample --model viewId=created-view-2
snap selected
```

Open Edit view and confirm deletion. The deleted view disappears, the
board reports the missing view and By person becomes selected.

```sh
b tap --role button --name 'Board view: Unclaimed chores'
b tap --role menuitem --name 'Edit view'
b expect --role dialog --name 'Edit view'
b expect --role textbox --name 'View name' --value 'Unclaimed chores'
b fill --role textbox --name 'View name' --value 'Spare chores'
b key Escape
b expect --role alertdialog --name 'Discard your changes?'
snap asking
b tap --within-role alertdialog --within-name 'Discard your changes?' --role button --name 'Keep editing'
b expect --role textbox --name 'View name' --value 'Spare chores'
b tap --role button --name 'Delete view'
b expect --role alertdialog --name 'Delete view?'
l expect-state --path '/TaskBoardExample/TaskBoard[]/TaskViewEditor[created-view-2]' --model confirming=true
snap confirm
b tap --within-role alertdialog --within-name 'Delete view?' --role button --name 'Confirm delete'
b expect --role dialog --name 'Edit view' --absent
b expect --role button --name 'Board view: Unclaimed chores' --absent
b expect --role button --name 'Board view: By person'
l expect-entry "$(last ConfirmedDelete)" --command 0.name=tasks/DeleteView \
  --command '0.args={"id":"created-view-2","version":"1"}' --out delete-entry.json
l expect-entry "$(last FoundMissingView)" --message viewId=created-view-2 \
  --event RequestedView.viewId=by-person --out fallback-entry.json
l expect-state --path /TaskBoardExample --model viewId=by-person
snap fallback
cleanup
```
