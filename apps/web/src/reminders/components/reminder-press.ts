import { Effect } from "effect";
import { Mount } from "effect/ui";

/**
 * Keep the page beneath a held press still if reminders arrive or leave.
 * A touch can synthesize click after pointerup. Release after that click,
 * with a timeout for gestures that never produce one.
 */
function holdInboxHeight(root: HTMLElement, view: Window, signal: AbortSignal) {
  let pointer: number | undefined;
  let timer: number | undefined;

  const release = () => {
    if (pointer === undefined) return;
    view.clearTimeout(timer);
    timer = undefined;
    pointer = undefined;
    root.style.removeProperty("block-size");
    root.style.removeProperty("overflow");
  };

  const options = { capture: true, signal };

  view.addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary) return;
      release();

      if (event.button !== 0 || event.ctrlKey) return;
      const { target } = event;

      if (
        !(target instanceof Element) ||
        root.contains(target) ||
        !root.parentElement?.contains(target)
      )
        return;

      pointer = event.pointerId;
      root.style.blockSize = `${root.getBoundingClientRect().height}px`;
      root.style.overflow = "clip";
    },
    options,
  );
  view.addEventListener(
    "pointerup",
    (event) => {
      if (event.pointerId === pointer) timer = view.setTimeout(release, 450);
    },
    options,
  );
  view.addEventListener(
    "pointercancel",
    (event) => {
      if (event.pointerId === pointer) release();
    },
    options,
  );
  view.addEventListener(
    "click",
    (event) => {
      if (event.detail > 0 && timer !== undefined) release();
    },
    options,
  );
  view.addEventListener("contextmenu", release, options);
  view.addEventListener("blur", release, { signal });
  root.ownerDocument.addEventListener("visibilitychange", release, { signal });
  signal.addEventListener("abort", release, { once: true });
}

/**
 * A native touch click can be retargeted after the row underneath it disappears.
 * Capture before delegated handlers, even when the replacement is outside the
 * inbox. Leave scrolling, focus, keyboard and assistive clicks to the browser.
 */
export const GuardReminderPress = Mount.make("GuardReminderPress", {}, (root: HTMLElement) =>
  Effect.callback<never>((_, signal) => {
    const view = root.ownerDocument.defaultView;

    if (view === null) return;
    holdInboxHeight(root, view, signal);

    const options = { capture: true, signal };
    let pressed: { button: Element; identity: string | null; enabled: boolean } | null = null;
    let repeatedAtStart = false;
    let previous: { x: number; y: number; at: number } | null = null;

    const repeatsTap = ({ clientX, clientY, timeStamp }: MouseEvent) =>
      previous !== null &&
      timeStamp - previous.at < 450 &&
      Math.hypot(previous.x - clientX, previous.y - clientY) < 20;

    const identityOf = (button: Element) =>
      button.closest("[data-reminder-action]")?.getAttribute("data-reminder-action") ?? null;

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
                identity: identityOf(button),
                enabled: event.isPrimary && !button.matches(':disabled, [aria-disabled="true"]'),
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
          identityOf(button) === start.identity &&
          !button.matches(':disabled, [aria-disabled="true"]')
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
