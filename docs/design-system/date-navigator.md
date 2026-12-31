# Date Navigator

Show which day, week or month someone is viewing and let them move through time.

## When to use

Use Date Navigator in [Meals](../../apps/web/src/pages/meals.ts) to plan next
week’s dinners or in [Calendar](../../apps/web/src/pages/calendar.ts) to
check tomorrow’s schedule. In **Gallery**, press **Previous week** and then
**Today** to return to the current week.

## When to avoid

Use [Date Input](date-input.md) to enter a date on a form. Use
[Segmented Control](segmented-control.md) to switch between Day, Week and
Month. Pair Date Navigator with [Calendar Pager](calendar-pager.md) when
people can also swipe through the same periods. Keep the buttons outside
the moving content and give both controls the same date limits.

## Anatomy and spacing

A [Card](card.md) surrounds the period heading and a group of buttons.
Its 1px border and 16px padding leave room for the date to wrap. Wall
padding is 24px. With at least 32rem of room inside the card, the buttons
sit at least 16px from the heading. In less space, the buttons
come first and the date wraps below them. A longer date never moves the
arrows away from the next tap.

The [Row](row.md) leaves 8px between buttons. Each target is at least
44px on touch screens and 56px on the wall.

## Variants and states

- **Meals · week** keeps just the two arrows and Today.
- **Calendar · day** and **Calendar · month** show different label lengths. Calendar
  opens [Mini Month](mini-month.md) from **Jump to date** to reach a date several periods away.
  The month example limits that choice to the three sample months.
- **Start boundary** and **End boundary** show the first and last weeks
  with the unavailable arrow disabled.
- **Waiting for date** disables navigation until Calendar knows the date.
- **Right to left** mirrors the arrows. Previous points right and Next points left.

## Interaction and accessibility

Name each arrow for its step, such as “Previous week”. At a range boundary,
disable the unavailable arrow and keep focus on it so the next Tab goes to
the neighboring control. Disable **Today** when already following today.

Keep the heading quiet while the first date loads. Announce subsequent
changes politely, reading the entire period as one phrase.

[Implementation](../../apps/web/src/components/date-navigator.ts) · [Cases](../../apps/web/test/components/date-navigator.cases.ts) · [Foundations](foundations.md)
