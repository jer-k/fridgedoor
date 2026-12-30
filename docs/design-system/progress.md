# Progress

Use Progress to show how much of a known total someone has completed. A count such as “3 of 5 chores” tells people what’s left without asking them to convert a percentage.

## When to use

- Show how many chores are done or how many stars someone has saved toward a reward.
- Use the default percentage when the share matters more than the individual items. For a count, give the bar a `max` and supply the words in `valueText`.

## When to avoid

- Use a [Badge](badge.md) for a count with no goal, such as the number of overdue tasks.
- Use the pending state on the [Button](button.md) that started a request when you don’t know how long it will take.

## Anatomy and spacing

When the label and value fit side by side, they share a baseline with at least 12px between them. Otherwise the value moves 4px below the label, still aligned to the trailing edge. Each can wrap across the full width. The rounded track sits 6px below the captions and is 8px tall at the default text size.

The fill starts at the leading edge, including in right-to-left layouts. Zero leaves the track empty. Even a small positive value shows at least the width of the rounded end, so keep the exact count visible when small differences matter.

## Variants and states

- Show both captions by default. Use `labelHidden` when a nearby heading already names the goal.
- Use `valueHidden` when the surrounding text gives the result. The Chores card already shows the count next to its heading, so only the track appears below.
- Keep the same units for `value` and `max`. The default maximum is 100. Values outside the range stop at the nearest end.

## Interaction and accessibility

Give each bar a meaningful label, even when visually hidden. Keep custom value text in sync with the number. The bar reports progress and has no controls of its own. A separate action, such as checking off a chore, updates it.

[Implementation](../../apps/web/src/components/ui/progress.ts) · [Cases](../../apps/web/test/components/ui/progress.cases.ts) · [Foundations](foundations.md)
