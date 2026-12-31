# Tabs

Open one of several related panels on the same page.

## When to use

In [Tasks](../../apps/web/src/tasks/components/task-board.ts), **Board** shows the
household’s work and **My routine** shows one person’s routine. Each
panel has its own content and actions. Try **Playground** and switch
between the two.

Two panels are enough. In [Lists](../../apps/web/src/pages/lists.ts),
Groceries and Errands each have their own items. Try **Two tabs**.

## When to avoid

- Use [Segmented Control](segmented-control.md) when the same items
  stay on screen and only their order, grouping or view changes. The
  **With tabs** example in that guide shows both controls together.
- Use a [link](button.md) to navigate to another page.
- Use [Radio Cards](radio-cards.md) to choose a value in a form.

## Anatomy and spacing

The selected tab has a 3px underline along the bottom of the strip.
The other tabs share a 1px baseline. Each label lines up with the text
in a [Card](card.md) below it. At default text size, side padding is
17px in standard layouts and 25px on the wall, including the card’s
1px border. Minimum tab heights are 44px and 56px respectively. Leave
16px between the strip and its panel.

## Variants and states

- **With an action.** Use one control beside the tabs when it applies
  to the open panel. It moves below the strip with a 12px gap when
  space runs out. Try **Action in 320px**.
- **Disabled.** Keep a temporarily unavailable panel visible. For
  example, Tasks keeps the other tabs in place while someone edits a task.
- **Overflow.** Keep names short. Labels stay on one line. A faded
  edge means there are more tabs in that direction. Swipe the strip
  to see them. In **Eight scrolling tabs**, reverse the order and
  watch the selected tab stay in view.

## Interaction and accessibility

Give the group a name such as “Household lists”. Tap a tab to open its
panel. With the keyboard, press Tab to enter the strip and use Left
or Right to move focus. Home and End reach the first and last tabs.
Press Enter or Space to open the focused panel. A disabled tab can
receive focus but cannot open.

The focus ring sits inside the tab, clear of the underline that marks
the open panel. Moving focus scrolls the tab into view without changing
the panel. Arrow direction reverses in right-to-left layouts.

[Implementation](../../apps/web/src/components/ui/tabs.ts) · [Cases](../../apps/web/test/components/ui/tabs.cases.ts) · [Foundations](foundations.md)
