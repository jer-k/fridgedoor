# Time Grid

Compare start times, durations and gaps in a household schedule.

## When to use

Use Time Grid for [Calendar’s Day and Week views](../../apps/web/src/calendars/components/time-views.ts).
Use Day to find a free half hour. Use Week to compare the same time across
several dates. On a phone, Calendar shows three dates at a time in Week.

In **Calendar day**, find the ten-minute package pickup. Switch to
**Calendar week** to see how it fits between the morning appointments
and the call to the school office.

## When to avoid

Use [Agenda](agenda.md) to read the next few events in order, especially
when names and locations matter more than gaps. Use [Month Grid](month-grid.md)
to see which dates are busy across a whole month.

## Anatomy and spacing

Place the date headings and all-day events above the scrolling hours.
The left column labels the hours. Each horizontal rule marks an hour.
The underline identifies today. A dot marks the current time at the edge
of today’s column. The line runs behind appointments so their labels stay
readable. Try **Busy day** to see where it meets Bike tune-up.

Place Time Grid inside [Calendar Pager](calendar-pager.md). The pager
draws the border and handles swipes between periods. Give the grid the
available height. The dates stay at the top as the hours scroll vertically.
The hour labels and date columns fit the available width.

A half-hour slot is 48px tall at standard density and 60px on the wall
at the default text size. As text grows, the slots grow to fit a short
appointment’s title and start time. A ten-minute event still occupies
ten minutes on the schedule. Its button extends beyond the colored strip to keep
the event easy to tap.

## Variants and states

- **Calendar week** follows Calendar’s phone layout. Use **Three-day wall
  week** to see larger controls in a narrow space. Try **Editable events**
  to select the school call and see its resize handle when space allows.
- Try **Busy day** to see overlapping appointments side by side.
  Switch to **Three days** on a phone to see the same appointments grouped
  under **4 events**. Press the count to open the day’s schedule. Colored
  strips show when each appointment starts and ends.
- A short appointment may show only its start time. A taller or wider
  one has room for the title and full time range. The button’s accessible
  name includes both the time range and title.
- All-day events can span dates. **+1 more** opens the day when another
  event cannot fit above the hours.
- **Spring forward** shows March 8 in Los Angeles. Press 2:30 AM in the
  skipped hour. The schedule reports the next valid time, 3:00 AM
  (`10:00 UTC`).

## Interaction and accessibility

Press **Scroll to now** to bring the current time into view. Use the arrow
keys to move between dates and times. In Week, Page Up and Page Down
request the previous or next week.

In Calendar, pressing an event opens [Calendar Details](calendar-details.md).
Pressing a date, empty slot or event count opens that day’s schedule.
Moving or resizing an editable event opens a review before saving.
Storybook reports the selection below the grid without changing a calendar.

[Implementation](../../apps/web/src/components/time-grid.ts) · [Cases](../../apps/web/test/components/time-grid.cases.ts) · [Foundations](foundations.md)
