# Mini Month

Jump to a day by browsing one month at a time. Browsing keeps the current
date selected until someone chooses another day.

## When to use

Use Mini Month when someone knows the date they want to see. In Calendar,
[Jump to date](../../apps/web/src/calendars/components/jump-to-date.ts) opens the
month containing the current selection. Choosing a day closes the dialog
and shows that day with the same view and people filters. In **Scheduled days**,
go to December and choose the 2nd to see the selection move.

## When to avoid

Use [Date Navigator](date-navigator.md) to step through nearby days, weeks
or months. Use [Date Input](date-input.md) for a form value such as a due
date. Use [Month Grid](month-grid.md) to compare plans across the month
and [Agenda](agenda.md) to read a day’s schedule.

## Anatomy and spacing

Previous and Next flank the month and year. The seven columns share the
available width. Leave room for seven 44px days, or seven 56px days on the
wall. Side padding shrinks first. If the days still can’t fit, the grid
scrolls horizontally while the month controls stay in place. When the grid
has less than 18rem of space, use the locale’s narrow weekday labels and
keep full weekday names available to screen readers. Leave a separate
space below the numbers for event dots, even at larger text sizes.

Use the card on its own. Inside a [Dialog](dialog.md), use the embedded
layout to avoid a second border and shadow. On narrow screens, Jump to
date uses the dialog’s side space and 44px targets even in wall mode.

## Variants and states

- **Everyday month** shows today underlined. **Scheduled days** adds event
  dots and fills the selected day. **Today and selected** shows all three
  cues on one day. Supply busy dates only when the schedule is known.
- **Embedded dialog** shows the borderless layout used in Jump to date.
- **French · Monday first** and **Arabic · right to left** show how labels,
  the start of the week and reading direction work together.
- **Earliest month** disables Previous. **Latest month** disables Next.

Switch the toolbar to wall density to compare larger dates and touch targets.

## Interaction and accessibility

Tab enters the grid once. Arrow keys move by day or week. Home and End
move to the edges of the week. Page Up and Page Down move by month.
Hold Shift with either key to move by year. Enter or Space selects the
focused day. Each day announces its full date and, when marked, “Has events”.

In Jump to date, focus starts on the selected day. Cancel or Escape leaves
the date unchanged. Return focus to the button that opened the dialog.

[Implementation](../../apps/web/src/components/mini-month.ts) · [Cases](../../apps/web/test/components/mini-month.cases.ts) · [Foundations](foundations.md)
