# Month Grid

See which days are busy and where plans span more than one day.

## When to use

Use Month Grid for [Calendar’s Month view](../../apps/web/src/calendars/components/month-view.ts).
Try **Family calendar** and follow the road trip across the weekend.
On a phone, pick a date to see the whole day in [Agenda](agenda.md).
On a wide display, open an event directly from the grid. In Storybook,
open the story in Canvas to give the calendar the full width of the window.

## When to avoid

Use [Mini Month](mini-month.md) for a quick jump to a date and
[Date Input](date-input.md) for a date on a form. Use [Agenda](agenda.md)
when the time, location and order of the day’s events matter most.

## Anatomy and spacing

Use body text for dates and semibold labels for weekdays, counts and event
titles. Times use the regular caption weight. Give event rows two spacing
units on each side and one above and below. Keep the calendar and pager
on the same text scale for their container queries.

Keep seven dates in each week. The responsive schedule adapts to the
space inside the calendar and the size of its text.

- At 56em and wider, events sit below their dates. Each week has room for
  two rows of events by default. A continuation arrow points to the rest
  of a multi-day event.
- Below 56em, a count replaces the event titles. The key above the grid
  explains the counts. The entire date opens that day.
- Below 19.25em, each week splits into a row of four dates and a row of
  three. Each date shows its own weekday. This keeps the labels and
  touch targets together as text grows.

## Variants and states

- **Busy overflow** shows four events on April 8. On a wide display,
  press **+2 more** to reach the events beyond the two visible rows.
  On a phone, press the date with the count of four.
- **Today and selection.** In the count layout, an underline marks today
  and an outline marks the selected cell. On wide displays, today has
  a ring and the selected date has a filled circle.
- **Schedule counts** previews a narrow calendar. **Empty month** keeps
  the dates available even when there are no events.
- **Chore progress** adds completed and total chores below or beside the date.
  Keep this fraction separate from the event count. **Loading counts**
  reserves space so a date stays under the same finger as the counts arrive.
- **Right to left** reverses the reading direction. Use the density toolbar
  to compare wall sizing.

## Interaction and accessibility

Arrow keys move by a day or week. Home and End move to the edges of the
week. Page Up and Page Down move by month and keep focus on a date.
Each date announces the full weekday and date. When available, event
counts and chore progress are announced with it.

In Calendar, pressing a date or its overflow button opens that day’s
Agenda. Pressing an event opens [Calendar Details](calendar-details.md).
Closing the dialog returns focus to that event. Use [Calendar Pager](calendar-pager.md)
for swiping between months.

[Implementation](../../apps/web/src/components/month-grid.ts) · [Cases](../../apps/web/test/components/month-grid.cases.ts) · [Foundations](foundations.md)
