import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button as KitButton, type ButtonElement } from "effect/ui/kit";

/** Drops what a finished button does on an event, whether it or a kit part on it would act. */
const silence = <M, R>(element: ButtonElement<M, R>): ButtonElement<M, R> =>
  View.withFields(element, {
    handlers: {},
    eventOptions: {},
    owned: element.owned.map((layer) => ({ ...layer, handlers: {}, eventOptions: {} })),
  });

/**
 * Applies a part to a disabled button, keeping what it says and dropping what
 * it does: the button stays focusable, so it still receives the events a part
 * answers. The part reads `disabled`, which the kit's button swaps for
 * `aria-disabled`.
 *
 * `forward` hooks run last set first. So the part's own hook runs before the
 * silence, and the kit's button cancels presses after it.
 */
export const disabledPart = <M, R>(
  h: Html.H<M>,
  bare: ButtonElement<M>,
  part: (element: ButtonElement<M>) => ButtonElement<M, R>,
): ButtonElement<M, R> =>
  part(
    KitButton(h, {
      element: bare,
      props: { disabled: true, focusableWhenDisabled: true },
    }).forward(silence),
  );
