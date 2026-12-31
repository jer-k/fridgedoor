const disabledSelector = ':disabled, [aria-disabled="true"]';

/**
 * Catch activation before Effect UI's delegated root capture listener.
 * A fresh pointer press can still have a multi-click count in Chromium.
 * WebKit can blur the button between a valid touch release and its click.
 * `button` is the button itself, or the element around a library `Button`,
 * which takes no listeners of its own.
 */
export function guardConfirmationPress(
  button: HTMLElement,
  pointerReadyAt: number,
  onIgnored: () => void,
  signal: AbortSignal,
) {
  const view = button.ownerDocument.defaultView;

  if (view === null) return;

  const options = { capture: true, signal };
  const targetsButton = (event: Event) => event.composedPath().includes(button);
  let pointerId: number | null = null;
  let releasedHere = false;
  let space = false;

  const reset = () => {
    pointerId = null;
    releasedHere = false;
    space = false;
  };

  const disabled = new MutationObserver(reset);
  disabled.observe(button, {
    attributes: true,
    attributeFilter: ["disabled", "aria-disabled"],
    subtree: true,
  });
  signal.addEventListener("abort", () => disabled.disconnect(), { once: true });

  const enabled = () => {
    if (disabled.takeRecords().length > 0) reset();

    return !button.matches(disabledSelector) && button.querySelector(disabledSelector) === null;
  };

  const ignore = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    onIgnored();
  };

  view.addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary) return;
      releasedHere = false;
      pointerId =
        targetsButton(event) &&
        event.button === 0 &&
        enabled() &&
        performance.now() >= pointerReadyAt
          ? event.pointerId
          : null;
    },
    options,
  );
  view.addEventListener(
    "pointerup",
    (event) => {
      if (!event.isPrimary) return;
      releasedHere = enabled() && pointerId === event.pointerId && targetsButton(event);
      pointerId = null;
    },
    options,
  );
  view.addEventListener(
    "pointercancel",
    (event) => {
      if (event.isPrimary) reset();
    },
    options,
  );
  view.addEventListener(
    "click",
    (event) => {
      const active = enabled();
      const matched = releasedHere;
      releasedHere = false;

      if (!targetsButton(event)) return;

      if (active && (event.detail === 0 || matched)) return;
      ignore(event);
    },
    options,
  );
  view.addEventListener(
    "keydown",
    (event) => {
      if (!targetsButton(event) || (event.key !== " " && event.key !== "Enter")) return;

      if (event.repeat || !enabled()) {
        ignore(event);
      } else if (event.key === " ") {
        space = true;
      }
    },
    options,
  );
  view.addEventListener(
    "keyup",
    (event) => {
      if (!targetsButton(event) || event.key !== " ") return;
      const startedHere = enabled() && space;
      space = false;

      if (!startedHere) ignore(event);
    },
    options,
  );
  button.addEventListener(
    "blur",
    () => {
      space = false;
    },
    options,
  );
  view.addEventListener(
    "blur",
    (event) => {
      if (event.target === view) reset();
    },
    options,
  );
}
