# Agenda

Show household events as a chronological list grouped by day.

## When to use

Use Agenda when someone needs to scan upcoming plans, compare events across days or open a
day or event for details. Try **Two-day timetable** to follow an overnight event from one day
into the next, then select either a date or an event.

[Calendar](../../apps/web/src/calendar/day-agenda.ts) uses the timetable to align start and end
times across rows. [Today](../../apps/web/src/today/today-dashboard.ts) embeds the standard
list in its **On the calendar** card and shows each owner alongside the event.

## When to avoid

Use Time Grid when duration, overlap and free space matter more than a compact chronological list.
Use Mini Month when people are choosing a date instead of reading its events.

## Anatomy and spacing

Agenda is one labelled region containing a day list. Each day has a date button followed by its
event buttons. The timetable places time in a stable leading column and puts the title, owner and
location beside it. The standard layout keeps the time and color marker close to the event copy.

The standalone panel has a 1px border and 12px of padding, increasing to 16px on the wall.
Day and event buttons are at least 44px tall in standard density and 56px on the wall.
Today supplies its own panel border and padding.

Long titles and locations wrap. Multi-day events appear on every displayed
day and say **Continues** where the visible segment crosses a day boundary. Compare **Long
content** and **Two-day timetable** at phone width and wall density.

## Variants and states

- **Timetable.** Use for the main calendar agenda and schedules where times should line up.
- **Standard list.** Use for a short list of plans inside a dashboard card.
- **Owners.** Show the known household member for a personal calendar. Agenda falls back to the
  calendar name when there is no matching member. Owner decoration is visual. The full owner name
  remains in the event's accessible name.
- **Current.** The current day is identified as **Today**. An event spanning the current instant is
  marked **Now**.
- **Selected.** A selected day or event stays pressed until the parent changes the selection.
- **Empty.** Keep the labelled region and explain that no events are scheduled. Do not add an
  inactive control.

## Interaction and accessibility

The date and every event are buttons. Tab enters the agenda once. Use the arrow keys to move between dates and events. Pressing a day or event sends its exact displayed date to the parent, including
the displayed segment of a multi-day event. The parent owns selection and feeds it back with
`selectedDay` or `selectedOccurrence`.

Each event's accessible name combines its time, title, location, owner and current state. Visual
owner decoration and color do not carry meaning alone. Preserve the heading order around Agenda
with `headingLevel`, and provide detail trigger IDs when a press opens a dialog.

[Implementation](../../apps/web/src/components/agenda.ts) · [Cases](../../apps/web/test/components/agenda.cases.ts) · [Foundations](foundations.md)
