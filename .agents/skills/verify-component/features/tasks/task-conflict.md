# Recover from a task edit conflict

Open Bring in the mail and edit its title. The fixture simulates another
device editing that task, rejects the write against version 1, then delivers
the new version through the board's change stream one second later.

## Sub-features

- `blocked` keeps the draft and disables Save while the editor still has version 1.
- `retry` re-enables Save with version 2, saves the draft and returns to the board.

## Drive

Use the [task recipe setup](README.md). Pause the clock before submitting to
capture the blocked state.

```sh
open TaskBoardExample/recovering-conflict
editor='/TaskBoardExample/TaskBoard[]/TaskEditor[mail]'
b clock install
b tap --role button --name 'Bring in the mail'
b expect --role dialog --name 'Edit task'
b fill --role textbox --name Title --value 'Sort the mail'
b tap --role button --name 'Save task'
b expect --role alert --name '' --text 'This task changed on another device. Save again to replace it with your changes, or Cancel to keep theirs.'
b expect --role button --name 'Save task' --disabled
b expect --role textbox --name Title --value 'Sort the mail'
l expect-entry "$(last SubmittedTask)" --command 0.name=tasks/SaveTask \
  --command '0.args.original={"id":"mail","version":"1"}' --out stale-entry.json
l expect-entry "$(last FailedTaskWrite)" --message error._tag=Conflict \
  --message 'version="1"' --out conflict-entry.json
l expect-state --path "$editor" --props 'task.version="1"' --model 'conflictVersion="1"' \
  --model 'title=Sort the mail'
snap blocked
```

Deliver the remote change, then retry from the same Drawer. The outgoing
write uses the refreshed version and the local title.

```sh
b clock run 1200
b expect --role button --name 'Save task' --enabled
b expect --role textbox --name Title --value 'Sort the mail'
l expect-entry "$(last ReceivedChange)" --command 0.name=tasks/RefreshBoard
l expect-state --path "$editor" --props 'task.version="2"' --props 'task.title=Check the mailbox' \
  --model 'conflictVersion="1"' --model 'title=Sort the mail'
snap refreshed
b tap --role button --name 'Save task'
b expect --role dialog --name 'Edit task' --absent
b expect --role button --name 'Sort the mail'
l expect-entry "$(last SubmittedTask)" --command 0.name=tasks/SaveTask \
  --command '0.args.original={"id":"mail","version":"2"}' \
  --command '0.args.details.title=Sort the mail' --out retry-entry.json
l expect-entry "$(last SucceededSaveTask)" --event RequestedClose._tag=RequestedClose
l expect-state --path '/TaskBoardExample/TaskBoard[]' --model editor=null
snap retried
cleanup
```
