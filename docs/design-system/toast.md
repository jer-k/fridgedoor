# Toast

Briefly confirm an outcome over the current screen without moving focus or
asking for a reply.

## When to use

Use Toast when a result matters beyond the control that started the action.
For example, confirm that the household calendar finished importing.
Try **Tones** to post each kind and **Replaced by id** to follow one save from
in progress to success or failure.

## When to avoid

Use [Hidden Text](hidden-text.md) when only assistive technology needs a short
update. Use [Alert](alert.md) for a result that must remain beside its subject,
especially a failure with a recovery action. Put a field error in its
[Field](field.md). Do not put a choice, Undo action or required recovery only in
a toast. It can disappear while someone is looking elsewhere.

## Anatomy and spacing

The viewport sits at the bottom end of the screen, clear of safe areas, the
on-screen keyboard and any app bar registered through `--fd-toast-clearance`.
Below 40rem, the stack fills the available width with at least 12px on each
side. On wider screens, it is at most 24rem wide with at least 1rem clearance.

Cards use the overlay surface and card radius, with 8px between cards.
At the default text size, each card has 16px of leading padding and 8px
on the other edges. The optional status icon aligns with the first line
and leaves a 12px gap before the title.

When the card is narrower than 13em at its current text size, the icon and
Dismiss share the top row. The message uses the full width below them with
8px of padding on each side. Long words and URLs wrap. If the message still
exceeds the space above the bottom edge, scroll the text to read the rest.
Dismiss stays in view and keeps its full touch target.

## Variants and states

- **Plain** reports neutral news without a status icon.
- **Success** confirms a completed action with a check.
- **Danger** reports a failure. It stays until dismissed and is announced at
  once. Keep the recovery path visible in the screen beneath it.
- **Loading** reports work in progress and stays until replaced. Post the same
  stable id with Success or Danger when the work finishes.
- **Detail** adds one concise line when the title cannot identify the result.
- **Many at once** shows the newest cards that fit, up to three. Older cards
  wait until there is room. The stack keeps six messages in total and drops
  the oldest waiting results first, keeping errors longest.

Plain and Success get five seconds when shown. Time spent waiting in the queue
doesn’t count. Posting the same id replaces the existing card and restarts its
timer. Timers pause while the stack is expanded,
the page is hidden or its window is not focused.

## Interaction and accessibility

The region exists before any result, so ordinary messages are announced
politely. Danger uses an immediate assertive announcement. A still preview in
the gallery deliberately announces nothing.

F6 moves focus into the toast region and F6 again returns to the page. Tab moves
through the cards and Dismiss buttons. Escape closes the focused toast. From the
region itself it returns to the page. Closing with the keyboard returns focus to
the next toast, the previous toast or the page without animating focus away.

When a message scrolls, Tab focuses the text so the arrow keys can scroll it.
On touchscreens, drag the text to read it or swipe from the icon row to dismiss.

Swipe toward the reading direction’s end to dismiss. A phone also accepts a
downward swipe. The card follows the pointer, then exits in that direction.
Otherwise it enters from 16px below over 160ms and exits 8px below over 120ms.
Reduced motion keeps only the opacity transition.

[Implementation](../../apps/web/src/components/ui/toast.ts) · [Cases](../../apps/web/test/components/ui/toast.cases.ts) · [Foundations](foundations.md)
