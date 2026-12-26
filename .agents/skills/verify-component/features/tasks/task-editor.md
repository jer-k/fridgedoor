# Task editor sheet

Use Add task to open a draft, then choose an assignee, icon, and schedule.
Tap a task title to edit a saved task. Cancel closes the draft. Closing a
changed draft any other way asks first. Deletion requires confirmation.

## Sub-features

- `validation` rejects missing titles, dates, times, weekdays and day parts, and out-of-range intervals.
- `presets` checks the exact saved details for all five creation presets.
- `cancel` discards an edited title without asking.
- `discard` asks before Escape loses an edited title.
- `delete` checks the alert dialog and the versioned deletion.
- `custom` preserves an existing custom recurrence when saving a title edit.

## Drive

Use the [task recipe setup](README.md). The helpers below scope input to
the Add task sheet and record the actual SaveTask Command with its full args.

```sh
open TaskBoardExample/editable
add_editor='/TaskBoardExample/TaskBoard[]/TaskEditor[]'
f() { b fill --within-role dialog --within-name 'Add task' --label "$1" --value "$2"; }
s() {
  b tap --within-role dialog --within-name 'Add task' --role combobox --name "$1" &&
    b tap --role option --name "$2"
}
c() { b tap --within-role dialog --within-name 'Add task' --role "$1" --name "$2"; }
t() { b tap --within-role dialog --within-name 'Add task' --role button --name "$1"; }
add() {
  b tap --role button --name 'Add task' &&
    b expect --role dialog --name 'Add task' &&
    f Title "$1"
}
invalid() {
  t 'Save task' &&
    b expect --role alert --name '' --text "$1" &&
    l expect-state --path "$add_editor" --model "error=$1" --model busy=false &&
    l entry "$(last SubmittedTask)" --json --out "$2-entry.json" |
      jq -e '.commands == []' &&
    snap "$2"
}
save() {
  t 'Save task' &&
    b expect --role dialog --name 'Add task' --absent &&
    b expect --role button --name "$1" &&
    l expect-entry "$(last SubmittedTask)" --message _tag=SubmittedTask \
      --command 0.name=tasks/SaveTask --command 0.args.original=null \
      --command "0.args.details=$2" --out "$3-entry.json" &&
    l expect-entry "$(last SucceededSaveTask)" --event RequestedClose._tag=RequestedClose &&
    snap "$3"
}
```

**Once.** Submit without a title, then set a date and save.

```sh
b tap --role button --name 'Add task'
invalid 'Enter a title.' missing-title
f Title 'Wash towels'
f 'Due date (optional)' 12/2/2026
save 'Wash towels' '{"title":"Wash towels","assignees":[],"completion":"any","position":8,"partsOfDay":[],"schedule":{"_tag":"Once","due":{"_tag":"Date","value":"2026-12-02"}}}' once
```

**Daily.** Use Morning and select one assignee and the Laundry icon. The
task appears in Ada's column after a successful write.

```sh
add 'Air the towels'
s Repeat Daily
f 'Start date' ''
invalid 'Enter a valid date.' missing-date
f 'Start date' 12/1/2026
s 'Time of day' 'Parts of day'
invalid 'Choose at least one part of the day.' missing-part
c checkbox Morning
t Ada
c radio Laundry
save 'Air the towels' '{"title":"Air the towels","assignees":["ada"],"completion":"any","position":9,"partsOfDay":["morning"],"icon":"🧺","schedule":{"_tag":"Repeating","start":{"_tag":"Date","value":"2026-12-01"},"rrule":{"freq":"DAILY"}}}' daily
```

**Weekdays.** Start on or after Saturday the fifth. A specific time gives
a zoned start on the following Monday.

```sh
add 'Water seedlings'
s Repeat Weekdays
f 'Start on or after' 12/5/2026
s 'Time of day' 'Specific time'
invalid 'Enter a valid time.' missing-time
t 'Due time (UTC) Choose time'
b tap --role radio --name 7
b tap --role radio --name 15
b tap --role radio --name AM
b tap --role button --name Done
save 'Water seedlings' '{"title":"Water seedlings","assignees":[],"completion":"any","position":10,"partsOfDay":[],"schedule":{"_tag":"Repeating","start":{"_tag":"ZonedDateTime","value":"2026-12-07T07:15:00","timeZone":"UTC"},"rrule":{"freq":"WEEKLY","byDay":[{"day":"MO"},{"day":"TU"},{"day":"WE"},{"day":"TH"},{"day":"FR"}]}}}' weekdays
```

**Weekly.** Choose Friday. The firsc checkbox Friday on or after December 1 is
December 4.

```sh
add 'Sweep the porch'
s Repeat Weekly
invalid 'Choose at least one weekday.' missing-weekday
c checkbox Friday
save 'Sweep the porch' '{"title":"Sweep the porch","assignees":[],"completion":"any","position":11,"partsOfDay":[],"schedule":{"_tag":"Repeating","start":{"_tag":"Date","value":"2026-12-04"},"rrule":{"freq":"WEEKLY","byDay":[{"day":"FR"}]}}}' weekly
```

**After completion.** The interval accepts whole numbers from 1 through 365.
A number typed outside that range is saved as the nearest limit, and an
emptied box is rejected.

```sh
add 'Change hand towels'
s Repeat 'Every N days after it’s done'
f 'Days after completion' ''
invalid 'Enter a whole number of days from 1 to 365.' interval
f 'Days after completion' 3
save 'Change hand towels' '{"title":"Change hand towels","assignees":[],"completion":"any","position":12,"partsOfDay":[],"schedule":{"_tag":"AfterCompletion","start":"2026-12-01","everyDays":3}}' after-completion
```

**Cancel and delete.** Reopen Wash towels, change its title and cancel.
Reopen it again and confirm its original title before deleting it.

```sh
b tap --role button --name 'Wash towels'
b fill --within-role dialog --within-name 'Edit task' --label Title --value 'Fold towels'
snap draft
b tap --within-role dialog --within-name 'Edit task' --role button --name Cancel
b expect --role dialog --name 'Edit task' --absent
b expect --role button --name 'Fold towels' --absent
l expect-entry "$(last ClickedCancel)" --event RequestedClose._tag=RequestedClose
l expect-state --path '/TaskBoardExample/TaskBoard[]' --model editor=null
snap cancelled
b tap --role button --name 'Wash towels'
b fill --within-role dialog --within-name 'Edit task' --label Title --value 'Fold towels'
b key Escape
b expect --role alertdialog --name 'Discard your changes?'
l expect-state --path '/TaskBoardExample/TaskBoard[]/TaskEditor[created-task-8]' --model asking=true
snap asking
b tap --within-role alertdialog --within-name 'Discard your changes?' --role button --name 'Keep editing'
b expect --role alertdialog --name 'Discard your changes?' --absent
b expect --role textbox --name Title --value 'Fold towels'
b key Escape
b tap --within-role alertdialog --within-name 'Discard your changes?' --role button --name Discard
b expect --role dialog --name 'Edit task' --absent
l expect-entry "$(last ClickedDiscard)" --event RequestedClose._tag=RequestedClose
b tap --role button --name 'Wash towels'
b expect --role textbox --name Title --value 'Wash towels'
b tap --role button --name 'Delete task'
b expect --role alertdialog --name 'Delete task?'
l expect-state --path '/TaskBoardExample/TaskBoard[]/TaskEditor[created-task-8]' --model confirming=true
snap confirm
b tap --within-role alertdialog --within-name 'Delete task?' --role button --name 'Confirm delete'
b expect --role dialog --name 'Edit task' --absent
b expect --role button --name 'Wash towels' --absent
l expect-entry "$(last ConfirmedDelete)" --command 0.name=tasks/DeleteTask \
  --command '0.args={"id":"created-task-8","version":"3"}' --out delete-entry.json
l expect-entry "$(last SucceededDeleteTask)" --event RequestedClose._tag=RequestedClose
snap deleted
cleanup
```

**Existing custom recurrence.** A custom recurrence comes from stored data.
Open the fixture whose filter task repeats every two months. Change the
title and submit. This fixture rejects writes, so check the outgoing
schedule and the preserved draft.

```sh
open TaskEditor/custom-schedule
b expect --role button --name 'Replace schedule'
b fill --role textbox --name Title --value 'Replace both water filters'
b tap --role button --name 'Save task'
b expect --role alert --name '' --text 'Couldn’t save this task.'
l expect-entry "$(last SubmittedTask)" --command 0.name=tasks/SaveTask \
  --command '0.args.original={"id":"filter","version":"1"}' \
  --command '0.args.details={"title":"Replace both water filters","assignees":["ada","max"],"completion":"any","position":1,"partsOfDay":["morning"],"notes":"Filter cartridges are in the utility closet.","schedule":{"_tag":"Repeating","start":{"_tag":"Date","value":"2026-12-01"},"rrule":{"freq":"MONTHLY","interval":2}}}' \
  --out custom-entry.json
l expect-state --path /TaskEditor --model draft.preset=custom --model 'title=Replace both water filters'
snap custom
cleanup
```
