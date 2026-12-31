# Popover

Popover opens a small panel next to a button. People can read a detail or change a setting while keeping the rest of the page in view.

## When to use

- Explain something beside its trigger, such as which bins go out tonight. Give an icon-only [Button](button.md) a specific accessible name.
- Offer a few settings that take effect immediately. For example, let someone choose who appears on a calendar without closing the panel after each selection.

## When to avoid

- Use a [Menu](menu.md) for a list of actions or Select for one choice.
- Use a [Dialog](dialog.md) for a simple edit that needs Save or Cancel. Use a dedicated [Page](page.md) for a multi-field form. Keep essential instructions visible on the page.

## Anatomy and spacing

The panel starts at the leading edge of the trigger. Align it to the end for a trailing button. The positioner leaves an 8px gap and 8px of clearance from the viewport edges when there is room. It can move the panel to the other side of the button.

Like [Menu](menu.md), the panel grows with its contents up to 20em or the space available, whichever is smaller. The limit scales with the panel’s text size so names have more room on a wall display. At the default text size it has a 1px border, 16px outer padding and 12px between the title and content and between items. The popup shadow separates it from the page.

## Variants and states

Use a text or icon trigger. Keep the title short and let long names wrap. A tall panel scrolls internally. Its title stays visible while scrolling unless the viewport is shorter than 30rem.

## Interaction and accessibility

- The visible title names the panel. Give each instance a stable, unique `id`, including each row in a list.
- Open with a click, tap, Enter or Space. Tab moves through the controls. Escape closes the panel and returns focus to the trigger.
- Press the trigger again, move focus out or press outside to dismiss. Changes already made stay in effect. Inside a dialog, Escape closes the popover first.
- The caller owns `open`. Keep the title and content in place through the closing animation.

[Implementation](../../apps/web/src/components/ui/popover.ts) · [Cases](../../apps/web/test/components/ui/popover.cases.ts) · [Foundations](foundations.md)
