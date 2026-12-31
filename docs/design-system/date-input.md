# Date Input

Type a calendar date or pick a day from a month.

## When to use

Use Date Input for a [chore’s due date](../../apps/web/src/tasks/components/task-editor.ts)
or a [countdown](../../apps/web/src/countdowns/components/countdown-settings.ts).
Typing is convenient for a date someone knows. The calendar helps when
they want to see which day falls on a weekend.

Try **British locale** to see the day first. In **Limits**, enter
`01/16/2027` and press Enter to see the allowed range.

## When to avoid

Use [Time Input](time-input.md) for a time of day. For a repeating schedule such as every
Monday and Wednesday, use [MultiChips](chips.md) for the weekdays.
Show a date as text when no one can change it.

## Anatomy and spacing

Give the field a visible label such as “Due date”. The calendar button
sits inside the trailing edge of the field. Put a hint or correction below
the box so it stays visible while someone types.

The calendar opens 8px from its trigger when space permits. It fits seven
44px days at standard density or seven 56px days on a wall, plus padding
and borders. On narrow screens the columns share the available width.
The grid reserves six weeks so a shorter month leaves space below its
last row. Long month names can wrap above the grid.

## Variants and states

- **Empty and optional** fields can start blank. Mark a field optional
  only when clearing it is allowed.
- **Limits** makes days before the minimum or after the maximum unavailable.
  Both boundary dates are valid.
- **Date range** pairs two labeled inputs. Choosing a start date sets the
  earliest allowed end date.
- **Disabled** prevents both typing and opening the calendar.
- **Error** explains how to correct the entry. Keep invalid text visible
  and show the expected order and any limits.

## Interaction and accessibility

Accept the displayed date order and ISO dates such as `2026-12-22`.
A valid entry commits on Enter or when focus leaves the field. Keep
incomplete text intact and explain what needs fixing on Enter or Save.

Open the calendar with the labeled button. Arrow keys move by day or
week. Enter selects a day. Escape closes the picker, keeps the draft and
returns focus to the button. The surrounding editor stays open.

[Implementation](../../apps/web/src/components/ui/date-input.ts) · [Cases](../../apps/web/test/components/ui/date-input.cases.ts) · [Foundations](foundations.md)
