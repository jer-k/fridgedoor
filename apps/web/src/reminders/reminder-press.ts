/**
 * A native touch click can be retargeted after the row underneath it disappears.
 * Capture before delegated handlers, even when the replacement is outside the
 * inbox. Leave scrolling, focus, keyboard and assistive clicks to the browser.
 */
export function guardReminderPress(root: HTMLElement, signal: AbortSignal) {
  const view = root.ownerDocument.defaultView;

  if (view === null) return;

  const options = { capture: true, signal };
  let pressed: { button: Element; identity: string | null; enabled: boolean } | null = null;
  let previous: { x: number; y: number; at: number } | null = null;

  const action = (event: MouseEvent) => {
    const target = event.target;

    if (!(target instanceof Element) || !root.contains(target)) return null;

    return target.closest("[data-reminder-action]");
  };

  view.addEventListener(
    "pointerdown",
    (event) => {
      const button = action(event);
      pressed =
        button === null
          ? null
          : {
              button,
              identity: button.getAttribute("data-reminder-action"),
              enabled: event.isPrimary && button.getAttribute("aria-disabled") !== "true",
            };
    },
    options,
  );

  view.addEventListener(
    "pointercancel",
    () => {
      pressed = null;
    },
    options,
  );

  view.addEventListener(
    "click",
    (event) => {
      if (event.detail === 0) return;

      const start = pressed;
      pressed = null;
      const button = action(event);
      const { clientX: x, clientY: y, timeStamp: at } = event;

      const repeated =
        previous !== null &&
        at - previous.at < 450 &&
        Math.hypot(previous.x - x, previous.y - y) < 20;

      if (!repeated && start === null && button === null) return;

      if (
        !repeated &&
        start !== null &&
        start.enabled &&
        button === start.button &&
        button.getAttribute("data-reminder-action") === start.identity &&
        button.getAttribute("aria-disabled") !== "true"
      ) {
        previous = { x, y, at };

        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation();
    },
    options,
  );
}
