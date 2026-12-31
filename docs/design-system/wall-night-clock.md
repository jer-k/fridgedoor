# Wall Night Clock

Keep the local time and finished kitchen timers visible while a wall display is dimmed.

## When to use

Use this clock when the wall display has been idle during its scheduled
night hours. Try **One finished timer** and tap anywhere on the clock to
wake the display. Use **Show clock** to repeat the example.

## When to avoid

Use the time on Today while the household is active. Use the photo
screensaver outside night hours. To set a time on a schedule, use
[Time Input](time-input.md).

## Anatomy and spacing

Center the time on a dark background. Leave up to 1rem between the time
and the timer count. On short displays or with enlarged text, move the
pair up together to leave room for the **Wake display** focus ring.
Keep the entire clock tappable.

## Variants and states

- **Clock only** shows the device’s local time in its preferred clock format.
- **One finished timer** and **Several finished timers** show a count
  below the time. The names and controls stay on the active display.
- Keep the clock dim in both themes. Use the palette’s dark-mode accent
  to distinguish finished timers.

## Interaction and accessibility

The app moves focus to **Wake display** and makes the page underneath
inert. A tap or key press wakes the display in place. Waking leaves
timers unacknowledged. The clock stays quiet as the minutes change.

In Storybook, each example has its own wake button. Use Enter or Space
to wake just the focused example.

[Implementation](../../apps/web/src/components/wall-night-clock.ts) · [Cases](../../apps/web/test/components/wall-night-clock.cases.ts) · [Foundations](foundations.md)
