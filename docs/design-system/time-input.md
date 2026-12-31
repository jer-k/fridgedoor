# Time Input

Pick a time of day from columns of hours, minutes and, where the locale uses it,
AM or PM.

## When to use

Use Time Input for a chore’s due time, the wall display’s quiet hours or another
time of day. Try **Odd minute** to see how an imported minute stays available
beside the five-minute choices. Use **24-hour clock** to check a locale without
AM or PM.

## When to avoid

Use [Date Input](date-input.md) for a calendar day. Use [Number Input](number-input.md)
for a duration or quantity. Show the time as text when no one can change it.
Time Input does not collect seconds, a time zone or a range of allowed times.

## Anatomy and spacing

Give the field a visible label such as “Dinner time”. A clock icon sits inside
the trailing edge of the box. When space is tight, AM or PM wraps onto its own
line so the time stays clear of the icon. Below 8rem of field width, the box
uses less horizontal padding to keep the digits together. The full box remains
tappable. The popup opens 8px from its trigger when space permits.

The popup has one scrollable column each for hours and minutes. A third column
shows AM and PM in a 12-hour locale. Each choice uses the shared 44px target at
standard density and 56px on a wall. The columns show between two and five and
a half rows as the available height changes. Scroll shadows indicate more
choices without taking space from the rows.

## Variants and states

- **Empty and optional** fields can start blank and offer Clear after a pick.
- **Required** leaves out Clear and lets the surrounding form enforce a value.
- **24-hour clock** follows the locale and leaves out the AM or PM column.
- **Odd minute** preserves a stored minute outside the usual five-minute steps.
- **Invalid stored value** reads as empty and sends no change until someone
  picks a valid time.
- **Imported seconds** displays hours and minutes. The original seconds stay
  intact until someone changes the time.
- **Disabled** prevents opening and selection.
- **Time range** composes two independently labeled Time Inputs. Time Input does
  not enforce ordering between them.

## Interaction and accessibility

Open the picker from the labeled box with a pointer, Enter, Space or either
vertical arrow key. Within a column, use the arrow keys to move and select.
Once the field has a time, each change applies immediately and the popup stays open.

In an empty field, choose the hour to set a time. If you choose the minutes or
AM/PM first, the picker remembers them until you pick the hour. Otherwise it
starts on the hour and defaults to AM on a 12-hour clock.

Done closes without another change. Clear sends `null`, closes and returns
focus to the box. Escape closes and returns focus without discarding an earlier
pick. The visible time follows the locale, while values remain `HH:mm` text on a
24-hour clock.

[Implementation](../../apps/web/src/components/ui/time-input.ts) · [Cases](../../apps/web/test/components/ui/time-input.cases.ts) · [Foundations](foundations.md)
