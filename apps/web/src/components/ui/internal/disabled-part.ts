import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button as KitButton, type ButtonElement } from "effect/ui/kit";

const silence = <M, R>(element: ButtonElement<M, R>): ButtonElement<M, R> =>
  View.withFields(element, {
    handlers: {},
    eventOptions: {},
    owned: element.owned.map((layer) => ({ ...layer, handlers: {}, eventOptions: {} })),
  });

/**
 * Preserve the part's attributes while suppressing its handlers, including
 * hover and synthetic clicks. The part reads the native disabled state
 * before the kit optionally switches it to aria-disabled to retain focus.
 *
 * `forward` hooks run last set first. So the part's own hook runs before the
 * silence, and the kit's button cancels presses after it.
 */
export const disabledPart = <M, R>(
  h: Html.H<M>,
  bare: ButtonElement<M>,
  part: (element: ButtonElement<M>) => ButtonElement<M, R>,
  focusableWhenDisabled: boolean,
): ButtonElement<M, R> =>
  part(
    KitButton(h, {
      element: bare,
      props: { disabled: true, focusableWhenDisabled },
    }).forward(silence),
  );
