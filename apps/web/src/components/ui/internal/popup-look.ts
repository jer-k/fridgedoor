import { smallGap } from "./spacing.ts";
import "./popup-look.css";

/**
 * The element around a popup and its trigger. It takes no box of its own.
 * Pass it to `trackPopupInput` so a popup the keyboard asks for is instant.
 */
export const popupRoot = "fd-popup-root contents";

/**
 * The kit positioner's reset. Its touch action keeps a swipe on the page
 * behind an open popup from scrolling it.
 */
export const popupPositioner = "m-0 overflow-visible border-0 bg-transparent p-0 touch-none";

/**
 * The look of a popup anchored to a trigger: surface, shadow, motion from the
 * trigger's corner, and a size that stays on screen and scrolls. Add the
 * corner and padding. The surface is `overlaySurface` with a deeper shadow,
 * since a popup often lies on a card of its own color.
 */
export const popupSurface = `fd-popup fd-overlay-motion origin-(--transform-origin) outline-none ease-out duration-menu data-ending-style:duration-menu-exit data-instant:duration-0 box-border border border-solid border-line bg-surface font-sans text-body text-ink shadow-popup`;

/** Date and time pickers size to their controls within the available space. */
export const pickerSurface = `${popupSurface} fd-picker-popup w-max rounded-control p-1`;

export const popupSpacing = {
  sideOffset: smallGap.pixels,
  collisionPadding: smallGap.pixels,
} as const;

/**
 * Marks `root` while the last input inside it was a key, which turns its
 * popup's motion off. Returns the cleanup.
 */
export const trackPopupInput = (root: Element) => {
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };

  root.addEventListener("keydown", () => root.setAttribute("data-keyboard", ""), options);
  root.addEventListener("pointerdown", () => root.removeAttribute("data-keyboard"), options);

  return () => listeners.abort();
};
