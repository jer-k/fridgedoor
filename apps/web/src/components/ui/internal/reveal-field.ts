/** What takes text or a value by dragging: text fields, selects and sliders. */
export const fields =
  "input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset]),textarea,select,[contenteditable]:not([contenteditable=false]),[role=slider]";

/** The space left around a revealed field and its error, when there is enough. */
const roomAround = 12;

const scrollerOf = (element: Element): Element | null => {
  const parent = element.parentElement;

  if (parent === null || /auto|scroll/u.test(getComputedStyle(parent).overflowY)) return parent;

  return scrollerOf(parent);
};

/**
 * Keeps the focused field's hint and error in view with it, below the header,
 * while the on-screen keyboard is up or while the field is invalid. `node` fills
 * the overlay's popup and `header` selects what stays above the content.
 * Returns how to stop.
 */
export const watchReveal = (node: HTMLElement, header: string): (() => void) => {
  const document = node.ownerDocument;
  const view = document.defaultView;
  const popup = node.closest<HTMLElement>("[role=dialog]");

  if (view === null || popup === null) return () => {};

  const viewport = popup.parentElement;
  const listening = new AbortController();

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
    const from = node.querySelector(header)?.getBoundingClientRect().bottom ?? 0;
    const to = scroller.getBoundingClientRect().bottom;
    const spare = to - from - (bottom - top);

    if (spare < 0) return field.scrollIntoView({ block: "nearest" });

    const gap = Math.min(roomAround, spare / 2);

    if (top < from + gap) scroller.scrollTop -= from + gap - top;
    else if (bottom > to - gap) scroller.scrollTop += bottom - (to - gap);
  };

  const keyboard = new view.MutationObserver(reveal);
  const errors = new view.MutationObserver(reveal);

  node.addEventListener("focusin", () => view.requestAnimationFrame(reveal), {
    capture: true,
    passive: true,
    signal: listening.signal,
  });

  if (viewport !== null) keyboard.observe(viewport, { attributeFilter: ["style"] });

  errors.observe(node, { subtree: true, attributeFilter: ["aria-describedby", "aria-invalid"] });

  return () => {
    listening.abort();
    keyboard.disconnect();
    errors.disconnect();
  };
};
