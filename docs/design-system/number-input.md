# Number Input

Number Input lets someone type a whole number or adjust it one step at a time.

## When to use

- Use it for a quantity people often adjust by a little, such as timer minutes or days between chores.
- Give each [Field](field.md) a visible label with the unit. For a duration, label the two boxes Minutes and Seconds.

## When to avoid

- Use [Input](input.md) for decimals, codes, values with leading zeros or a draft you need to validate exactly as typed.
- Use Select when the choices have distinct names. Show plain text for a value that cannot be edited.

## Anatomy and spacing

The centered digits sit between a minus and a plus button inside the same 1px border as Input. Each button reserves its full width, even at a limit.

| Density         | Minimum height | Width per button | Digit size |
| --------------- | -------------: | ---------------: | ---------: |
| Standard        |           44px |             44px |       16px |
| Compact desktop |           36px |             36px |       14px |
| Wall            |           56px |             56px |       22px |

Allow room for the longest expected value and both buttons. Stack paired fields when that space runs out. Check the result with enlarged text.

## Variants and states

- An empty box sends `null` when cleared. Zero is a value. Use the optional label on Field for values people may skip. Set `required` on Number Input when a value is mandatory.
- The default step is one. Set a larger whole step for regular intervals. Steps count from the minimum or zero. Choose a maximum that a step can reach.
- At a limit only the button that would go past it is disabled. Disabling the Field disables all three controls. Put hints and errors on Field.

## Interaction and accessibility

Tap a button to step once or hold it to repeat. The button names include the field label. Tab moves between boxes. Up and Down step the value. Hold Shift for larger jumps. With a five-second step, Shift and Up move from 35 to 50, then 100. Home and End reach the configured limits.

Apply `onChange` immediately. Typing a number outside the limits sends the nearest limit while the box still shows the draft. Enter or leaving the box displays the accepted value.

[Implementation](../../apps/web/src/components/ui/number-input.ts) · [Cases](../../apps/web/test/components/ui/number-input.cases.ts) · [Foundations](foundations.md)
