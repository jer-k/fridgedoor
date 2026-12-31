# Event Card

Show the time, place and other details of one event under its title.

## When to use

Use Event Card inside an existing view that already names the event.
[Calendar Details](calendar-details.md) uses it when someone taps an
event on Today to check where to meet.

Try **Clock change**. The clocks both read 1:30 AM, but the offsets show
that the event lasts an hour.

## When to avoid

Use [Calendar Details](calendar-details.md) to open the event in a dialog
with actions. Use [Agenda](agenda.md) to let someone scan several events
and choose one.

## Anatomy and spacing

The surrounding view supplies the heading, padding and border. Keep 4px
between the date and time, 8px between the avatar and name, and 12px
between groups. Omit empty fields so they leave no gaps.

## Variants and states

- **Timed events** use the display time zone. Show both offsets when the
  clocks change and a single time when the start and end are the same.
- **Overnight** puts the start and end on separate rows. Keep each time
  beside its date when it fits and directly below it when space is tight.
- **All-day events** keep their calendar dates in every time zone.
  Show the last day someone can attend, excluding the end date supplied
  by the calendar.
- **Owner** shows a name beside a decorative avatar. “Unowned” means
  nobody is assigned. “Owner unknown” means the app lacks the details
  to identify the owner.

## Interaction and accessibility

Event Card is read-only. Keep actions and keyboard focus in the surrounding
view. Give the event one visible heading. Preserve line breaks in notes and
display imported markup as plain text.

[Implementation](../../apps/web/src/calendars/components/event-card.ts) · [Cases](../../apps/web/test/calendars/components/event-card.cases.ts) · [Foundations](foundations.md)
