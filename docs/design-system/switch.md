# Switch

Turn a setting on or off and apply the change immediately.

## When to use

On [Calendar](../../apps/web/src/pages/calendar.ts), turning on **Show chores**
adds chores to the current view. Turning it off hides them again. There is
nothing to save. Try **Playground** and press the label to change the setting.

Keep the label the same in both positions. “Show chores” describes what
happens when the setting is on.

## When to avoid

- Use a [Checkbox](checkbox.md) for a choice that takes effect when
  someone presses Save, as in [reminder settings](../../apps/web/src/reminders/components/reminder-settings.ts).
- Use [Check Row](check-row.md) to mark a task done.
- Use a [Segmented Control](segmented-control.md) to choose between named
  views such as List and Calendar. Use [Member Picker](member-picker.md) to filter by person.

## Anatomy and spacing

[Field](field.md) puts the switch after its label with a 12px gap.
Hints and errors sit below the label. When the label wraps, the switch
stays aligned with its first line.

The track grows to at most 48 × 28px with a 1px border. Enlarging the
text beyond that point leaves room for the label.
The 22px thumb sits 3px from the edge. The label and the area around
the track accept a press. The target is 44px tall in standard layouts
and 56px on the wall.

## Variants and states

- **On and off.** Both the color and the position of the thumb show the state.
  In right-to-left layouts the thumb moves left to turn on.
- **Disabled.** Keep the current value visible. Explain why the setting
  is unavailable if the reason is unclear.
- **Error.** If a change fails, show the actual value and explain how
  to try again. Use a hint for guidance that applies in both states.

## Interaction and accessibility

Tab to the switch and press Space or Enter to toggle it. The thumb
slides for 120ms after a tap. It moves immediately with keyboard focus
or reduced motion. A screen reader announces the label and the on or
off state. Hide the visible label only when nearby text already names
the setting.

[Implementation](../../apps/web/src/components/ui/switch.ts) · [Cases](../../apps/web/test/components/ui/switch.cases.ts) · [Foundations](foundations.md)
