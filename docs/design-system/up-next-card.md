# Up Next Card

Show how soon the next appointment starts or when the current one ends.

## When to use

Use one Up Next Card on [Today](../../apps/web/src/today/components/today-dashboard.ts)
when someone walking past the display needs to know how long they have
before leaving. Try **Upcoming** and move the clock to the start of the event.

## When to avoid

Use [Agenda](agenda.md) to scan several events or show an all-day reminder.
Use [Event Card](event-card.md) for details under an existing event title.

## Anatomy and spacing

Keep the countdown above the event title and the start time, duration,
location and owner below it. Leave 4px between rows and 8px between
details. The title grows with the available space, up to Orchard’s title
size. Longer titles wrap.

The dashboard widget uses [Card](card.md) for its border and padding.
On the wall, Today supplies the spacing and leaves the border off. At
21rem or less, hide the illustration so the event has the full width.

## Variants and states

- **Up next** rounds the wait up to the next minute. The last minute
  reads “In under a minute”.
- **Happening now** shows the end time. An overnight event includes the
  date, and a clock change shows both UTC offsets.
- **Starting now** marks an event with no duration at its start instant.
  **Ended** appears if the clock passes the event before it is replaced.
- Today picks the earliest upcoming timed event. If none remain, it picks
  the most recently started event still in progress.

## Interaction and accessibility

Use the **View event details** button to open [Calendar Details](calendar-details.md).
Closing the dialog returns focus to the button. Keep the countdown out of
live regions so each update stays quiet. The owner’s name identifies the
person, so the avatar is decorative.

[Implementation](../../apps/web/src/calendars/components/up-next-card.ts) · [Cases](../../apps/web/test/calendars/components/up-next-card.cases.ts) · [Foundations](foundations.md)
