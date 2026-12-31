# First Run

Help someone add the first household member from Tasks.

## When to use

Show this card on the [task board](../../apps/web/src/tasks/components/task-board.ts) when
the household has no members. Compare **Empty household** and **Alongside
tasks** to see which action gets priority.

## When to avoid

Once the household has members, someone who has no tasks needs a way to
add a task. Use [Empty State](empty-state.md) for that prompt. A roster
that’s still loading or failed to load doesn’t establish that the household
is empty.

## Anatomy and spacing

[Card](card.md) supplies the 1px border, 16px padding and 12px gaps between
the heading, explanation and action. Padding grows to 24px on the wall.
Align the [Button](button.md) link with the card’s trailing padding in
both states. Its tap target is 44px, or 56px on the wall.

## Variants and states

- **Empty household** gives the green action to member setup when the
  board has neither people nor tasks.
- **Alongside tasks** keeps the existing tasks available. **Add task**
  stays green in the page header and member setup becomes secondary.

## Interaction and accessibility

The heading “Who lives here?” names the card. Tab to the link named
“Add household members” and press Enter to open Settings. Choose the
plus beside Members to add a person. Settings may require an administrator
to sign in first.

[Implementation](../../apps/web/src/components/first-run.ts) · [Cases](../../apps/web/test/components/first-run.cases.ts) · [Foundations](foundations.md)
