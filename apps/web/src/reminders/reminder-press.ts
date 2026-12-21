import { Effect } from "effect";
import { Mount } from "effect/ui";

/**
 * A native touch click can be retargeted after the row underneath it disappears.
 * Capture before delegated handlers, even when the replacement is outside the
 * inbox. Leave scrolling, focus, keyboard and assistive clicks to the browser.
 */
export const GuardReminderPress = Mount.make("GuardReminderPress", {}, (root: HTMLElement) =>
  Effect.callback<never>((_, signal) => {
    const view = root.ownerDocument.defaultView;

    if (view === null) return;

    const options = { capture: true, signal };
    let pressed: { button: Element; identity: string | null; enabled: boolean } | null = null;
    let repeatedAtStart = false;
    let previous: { x: number; y: number; at: number } | null = null;

    const repeatsTap = ({ clientX, clientY, timeStamp }: MouseEvent) =>
      previous !== null &&
      timeStamp - previous.at < 450 &&
      Math.hypot(previous.x - clientX, previous.y - clientY) < 20;

    const action = (event: MouseEvent) => {
      const target = event.target;

      if (!(target instanceof Element) || !root.contains(target)) return null;

      return target.closest("button") ?? target;
    };

    view.addEventListener(
      "pointerdown",
      (event) => {
        const button = action(event);
        repeatedAtStart = repeatsTap(event);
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
        repeatedAtStart = false;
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
        const repeated = repeatedAtStart || repeatsTap(event);
        repeatedAtStart = false;

        if (!repeated && start === null && button === null) return;

        if (
          !repeated &&
          start !== null &&
          start.enabled &&
          button === start.button &&
          button.getAttribute("data-reminder-action") === start.identity &&
          button.getAttribute("aria-disabled") !== "true"
        ) {
          if (start.button.matches("button"))
            previous = { x: event.clientX, y: event.clientY, at: event.timeStamp };

          return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();
      },
      options,
    );
  }),
);
