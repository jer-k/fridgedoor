# Hidden Text

Give screen readers the context a sighted reader gets from a symbol,
position or change on screen.

## When to use

Add a few words beside a value, such as “Duration” before “30 min”.
Use a live status for a change that happens away from focus, such as
adding an item to a list.

## When to avoid

Keep instructions and errors visible. Use a [Field](field.md) for a
control’s label and hint, or an [Alert](alert.md) for a problem that
needs attention. An icon-only [Button](button.md) already takes a label.
Repeating that label in Hidden Text can make the name confusing.

## Anatomy and spacing

Hidden Text uses Tailwind’s `sr-only` utility. It clips the text and
takes it out of the layout while keeping it in the accessibility tree.
It adds no visible space, border or gap. It still counts as a child
element. When a Row gives its first or last child extra space, put
Hidden Text inside the visible child or outside the Row.

## Variants and states

- **Standalone text** uses a `div` by default. On Today, the dinner link
  includes “Meal planner” or “View recipe” to explain where it goes.
- **Inline text** uses a `span` inside a sentence. Leave a space between
  the hidden words and the visible value.
- **Live status** uses a `p` with `role="status"`. Start with an empty
  element and update its text in place. In Lists, the status says
  “Adding…” while a request is in progress and clears when it finishes.

## Interaction and accessibility

In the gallery, press **Add milk** twice to hear the count change.
The visible transcript is excluded from the accessibility tree so the
message appears only once.

Keep focus on the control the person used. Hidden Text needs no Tab stop.
Keep buttons, links and other focusable controls visible.

Check the browser’s accessibility tree for missing or repeated words.
Then listen with a screen reader to check the timing of announcements.
The browser and screen reader can differ in how they speak punctuation
and when they announce changes.

[Implementation](../../apps/web/src/components/ui/hidden-text.ts) · [Cases](../../apps/web/test/components/ui/hidden-text.cases.ts) · [Foundations](foundations.md)
