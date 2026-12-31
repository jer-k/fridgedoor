# Calendar Details

Open one event or one day’s schedule without losing the current place in the calendar.

## When to use

Use Calendar Details when someone selects a date or event in [Agenda](agenda.md),
a calendar grid or [Today](../../apps/web/src/today/components/today-dashboard.ts).
Try **Populated day** to see how a household can check what’s on for the day,
then open an event to find its time, location and owner.

## When to avoid

Use [Agenda](agenda.md) to browse plans across days. Use [Dialog](dialog.md)
for a different task such as renaming a list. Give a multi-field event editor
its own [Page](page.md) so someone can make changes without losing their draft.

## Anatomy and spacing

[Dialog](dialog.md) supplies the panel, title and footer. They share 20px side
padding. Keep 12px between groups in the body and 8px between actions.
The event title appears once, in the heading. [Event Card](event-card.md) displays the details
below it without extra padding or a second border.

## Variants and states

- **Event.** Show the selected occurrence in the household’s time zone.
  Keep all-day dates on their original calendar days. Include the owner’s
  name alongside the avatar and show the calendar name when available.
- **Day.** Use **Day summary** when the page already lists the events, as
  Today does. Include selectable rows when someone needs to choose an
  event, as in the [time grid](../../apps/web/src/calendars/components/time-views.ts).
  A pending or failed read needs a status or retry action. Show “No events scheduled.”
  only after the day has loaded.
- **Actions.** Offer **Close** on its own for read-only details. Add
  **Edit event** when the person can change the event. The **Editable event**
  example reports which event the app would open in the editor. Keep travel and
  preparation controls with their related content.

## Interaction and accessibility

Focus the heading when the dialog opens. **Close**, Escape and a press
outside request dismissal. Return focus to the date or event that opened it.
In **Travel time**, change the minutes and press **Close**. Ask before
discarding unsaved changes. **Keep editing** returns to the same details
with the draft intact.

[Implementation](../../apps/web/src/calendars/components/calendar-details.ts) · [Cases](../../apps/web/test/calendars/components/calendar-details.cases.ts) · [Foundations](foundations.md)
