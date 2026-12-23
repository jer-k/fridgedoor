const phones = "(width < 40rem)";

const fields =
  "input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset]),textarea,select,[contenteditable]:not([contenteditable=false]),[role=slider]";

const scrollsSideways = (element: Element) =>
  element.scrollWidth > element.clientWidth &&
  /auto|scroll/u.test(getComputedStyle(element).overflowX);

/** The space left around a revealed field and its error, when there is enough. */
const roomAround = 12;

const scrollerOf = (element: Element): Element | null => {
  const parent = element.parentElement;

  if (parent === null || /auto|scroll/u.test(getComputedStyle(parent).overflowY)) return parent;

  return scrollerOf(parent);
};

/**
 * What a kit `Drawer` leaves to a sheet, watched from the element that fills
 * its popup. Reports the edge the sheet is on. Keeps a touch on a text field,
 * slider or sideways scroller from swiping it, and holds a sheet that is still
 * moving where it is pressed. Marks a pressed popup, so one opened from the
 * keyboard still settles with motion after a swipe. Keeps the focused field's
 * hint and error in view with it while the on-screen keyboard is up, or while
 * the field is invalid. Returns how to stop.
 */
export const watchSheet = (
  node: HTMLElement,
  onEdge: (edge: "down" | "left" | "right") => void,
): (() => void) => {
  const document = node.ownerDocument;
  const view = document.defaultView;
  const popup = node.closest<HTMLElement>("[role=dialog]");

  if (view === null || popup === null) return () => {};

  const viewport = popup.parentElement;
  const sibling = viewport?.previousElementSibling;
  const backdrop = sibling instanceof HTMLElement ? sibling : null;
  const narrow = view.matchMedia(phones);
  const listening = new AbortController();
  const capture = { capture: true, passive: true, signal: listening.signal };
  const marked: Array<Element> = [];
  let frame = 0;
  let held = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  let pressed = false;

  const edge = () => {
    if (narrow.matches) return "down";

    return view.getComputedStyle(node).direction === "rtl" ? "left" : "right";
  };

  const report = () => onEdge(edge());

  const reveal = () => {
    const field = document.activeElement;

    if (!(field instanceof view.HTMLElement) || !node.contains(field) || !field.matches(fields)) {
      return;
    }

    const keyboardUp = viewport?.style.getPropertyValue("--keyboard-inset");

    if (!keyboardUp && field.getAttribute("aria-invalid") !== "true") return;

    const scroller = scrollerOf(field);

    if (scroller === null) return;

    const described = field.getAttribute("aria-describedby")?.split(" ") ?? [];

    const boxes = [field, ...described.map((id) => document.getElementById(id))].flatMap(
      (element) => element?.getBoundingClientRect() ?? [],
    );

    const top = Math.min(...boxes.map((box) => box.top));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    const from = node.querySelector(".fd-sheet-header")?.getBoundingClientRect().bottom ?? 0;
    const to = scroller.getBoundingClientRect().bottom;
    const spare = to - from - (bottom - top);

    if (spare < 0) return field.scrollIntoView({ block: "nearest" });

    const gap = Math.min(roomAround, spare / 2);

    if (top < from + gap) scroller.scrollTop -= from + gap - top;
    else if (bottom > to - gap) scroller.scrollTop += bottom - (to - gap);
  };

  const keyboard = new view.MutationObserver(reveal);
  const errors = new view.MutationObserver(reveal);

  const place = (x: number, y: number) => {
    popup.style.setProperty("--fd-sheet-caught-x", `${x}px`);
    popup.style.setProperty("--fd-sheet-caught-y", `${y}px`);
  };

  const resume = () => {
    popup.removeAttribute("data-caught");
    popup.style.removeProperty("--fd-sheet-caught-x");
    popup.style.removeProperty("--fd-sheet-caught-y");
    backdrop?.removeAttribute("data-caught");
    backdrop?.style.removeProperty("--fd-sheet-scrim");
    held = { x: 0, y: 0 };
  };

  const letGo = () => {
    view.cancelAnimationFrame(frame);
    resume();

    for (const element of marked.splice(0)) element.removeAttribute("data-swipe-ignore");
  };

  const hold = () => {
    if (popup.hasAttribute("data-ending-style")) return;

    const before = popup.getBoundingClientRect();

    const scrim = backdrop === null ? "1" : view.getComputedStyle(backdrop).opacity;

    popup.setAttribute("data-caught", "");
    place(0, 0);

    const rest = popup.getBoundingClientRect();

    held = { x: before.x - rest.x, y: before.y - rest.y };

    if (Math.abs(held.x) < 0.5 && Math.abs(held.y) < 0.5) return resume();

    place(held.x, held.y);
    backdrop?.style.setProperty("--fd-sheet-scrim", scrim);
    backdrop?.setAttribute("data-caught", "");
  };

  const press = (target: EventTarget | null, x: number, y: number) => {
    if (!(target instanceof Element) || target.closest("[role=dialog]") !== popup) return false;

    letGo();
    popup.setAttribute("data-touched", "");

    for (let element: Element | null = target; element !== null && element !== popup;) {
      if (
        !element.hasAttribute("data-swipe-ignore") &&
        (element.matches(fields) || scrollsSideways(element))
      ) {
        element.setAttribute("data-swipe-ignore", "");
        marked.push(element);
      }

      element = element.parentElement;
    }

    start = { x, y };
    hold();

    return true;
  };

  const drag = (x: number, y: number) => {
    if (held.x === 0 && held.y === 0) return;

    const toward = edge();

    if (toward === "down") return place(0, Math.max(0, held.y + Math.min(0, y - start.y)));

    const back = Math.min(0, toward === "right" ? x - start.x : start.x - x);

    place(Math.sign(held.x) * Math.max(0, Math.abs(held.x) + back), 0);
  };

  const lift = () => {
    if (!pressed) return;

    pressed = false;
    frame = view.requestAnimationFrame(() => {
      frame = view.requestAnimationFrame(letGo);
    });
  };

  node.addEventListener(
    "touchstart",
    (event) => {
      const touch = event.touches[0];

      if (event.touches.length === 1 && touch !== undefined) {
        pressed = press(event.target, touch.clientX, touch.clientY);
      }
    },
    capture,
  );
  node.addEventListener(
    "touchmove",
    (event) => {
      const touch = event.touches[0];

      if (pressed && touch !== undefined) drag(touch.clientX, touch.clientY);
    },
    capture,
  );
  node.addEventListener("touchend", lift, capture);
  node.addEventListener("touchcancel", lift, capture);
  node.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType !== "touch" && event.button === 0) {
        pressed = press(event.target, event.clientX, event.clientY);
      }
    },
    capture,
  );
  document.addEventListener(
    "pointermove",
    (event) => {
      if (pressed && event.pointerType !== "touch") drag(event.clientX, event.clientY);
    },
    capture,
  );
  document.addEventListener(
    "pointerup",
    (event) => {
      if (event.pointerType !== "touch") lift();
    },
    capture,
  );
  node.addEventListener("focusin", () => view.requestAnimationFrame(reveal), capture);

  if (viewport !== null) keyboard.observe(viewport, { attributeFilter: ["style"] });

  errors.observe(node, { subtree: true, attributeFilter: ["aria-describedby", "aria-invalid"] });
  narrow.addEventListener("change", report, { signal: listening.signal });
  report();

  return () => {
    listening.abort();
    keyboard.disconnect();
    errors.disconnect();
    letGo();
  };
};
