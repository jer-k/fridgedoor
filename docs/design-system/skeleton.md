# Skeleton

Reserve space for content while it loads for the first time.

## When to use

Match the shape of the content people are waiting for. [Meals](../../apps/web/src/pages/meals.ts)
uses a single line for each dinner title. [Settings](../../apps/web/src/pages/settings.ts)
shows groups of lines in cards.

Try **Swap to loaded rows** and choose **Finish loading**. The chores
replace the placeholders. Choose **Load again** to repeat the transition.

## When to avoid

Keep existing content visible during a refresh. Use [Progress](progress.md)
when you can show how much work is complete. Once the request finishes,
show the results, an [Empty State](empty-state.md) for no results or
an [Alert](alert.md) with a way to retry after a failure.

## Anatomy and spacing

The parent sets the width and supplies any padding or card border. Match the
number of lines or rows to the space the loaded content will need.

- Text bars occupy one line of body text each. The final bar is shorter.
- Each row leaves 8px between the marker and the text. The two bars use
  the same 4px gap as the title and detail in a [List Row](list-row.md).
  A long title or detail can still wrap onto another line when it loads.
- A block fills the available width and is 8rem tall.

## Variants and states

Choose **Text lines** for prose, **List rows** for repeated items and
**Block** for a picture. Text and rows default to three items. A block
always renders once. Compare **One list row** with **List rows in a 320px card**
to check how the shape fits its container.

## Interaction and accessibility

Give the status a short label that names the content, such as “Loading
settings”. Announce one status for a group that loads together. The shapes
are hidden from screen readers and never take focus.

The placeholder appears immediately. Its pulse waits 400ms, then fades
between full and 45% opacity over 1.6 seconds in each direction. With
reduced motion it stays still.

[Implementation](../../apps/web/src/components/ui/skeleton.ts) · [Cases](../../apps/web/test/components/ui/skeleton.cases.ts) · [Foundations](foundations.md)
