# Calendar Pager

Move one day, week or month at a time while keeping the same calendar view.

## When to use

Use Calendar Pager around a [month grid](../../apps/web/src/calendars/components/month-view.ts)
or a [day or week grid](../../apps/web/src/calendars/components/time-views.ts). Pair swiping
with the visible buttons in [Date Navigator](date-navigator.md). Someone
checking next week’s plans should be able to get there without knowing a
gesture.

In **Months**, go forward from December to January. Open **Music lesson**,
then try the same steps in **Right to left**.

## When to avoid

Use [Segmented Control](segmented-control.md) to switch between Day, Week
and Month. Use [Date Input](date-input.md) to pick a specific date in a form.
Use [Agenda](agenda.md) for a continuous list of events across days.

## Anatomy and spacing

The pager draws a 1px border, rounded corners and a panel shadow. The grid
inside owns its spacing. Keep navigation outside the moving area so the
buttons stay in place when the period changes. Use the same date limits
for swipes, keyboard commands and buttons.

## Variants and states

- **Months** shows the selected month. Disable the previous or next button
  at the corresponding end of the range.
- **Right to left** reverses the horizontal gestures and arrows.
- **Native schedule scrolling** lets the schedule scroll independently.
  Scrolling inside it should leave the selected period unchanged.
- **Held period** shows a declined request. A swipe returns to December.
  The buttons still work because the example lets them set the month directly.

## Interaction and accessibility

Give the region a name such as “Browse weeks” and announce the newly
selected period. Only the current period should receive focus. If paging
removes the focused item, move focus back to the pager.

With the pager itself focused, use Page Up and Page Down, or hold Alt and
press a horizontal arrow. Controls inside the calendar keep their own keys.
Leave vertical scrolling and pinch zoom available.

[Implementation](../../apps/web/src/components/calendar-pager.ts) · [Cases](../../apps/web/test/components/calendar-pager.cases.ts) · [Foundations](foundations.md)
