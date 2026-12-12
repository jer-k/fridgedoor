// @vitest-environment happy-dom
import { expect, it } from "@effect/vitest";
import { trackSwipe } from "../../src/internal/swipe.ts";

const idle = () => {};

const pointer = (target: HTMLElement, type: string, clientX: number, clientY: number) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      pointerType: "touch",
      pointerId: 1,
      isPrimary: true,
      bubbles: true,
      cancelable: true,
      clientX,
      clientY,
    }),
  );

it.each(["data-pager-viewport", "data-carousel-viewport"])(
  "a nested swipe row shares the vertical axis and owns the horizontal axis inside %s",
  (containerPart) => {
    const parent = document.createElement("div");
    const row = document.createElement("div");
    parent.setAttribute(containerPart, "");
    row.setAttribute("data-swipe-actions-viewport", "");
    parent.append(row);
    document.body.append(parent);

    const released: Array<string> = [];
    let parentHorizontal = false;

    const tracker = (node: HTMLElement, horizontal: () => boolean, name: string) =>
      trackSwipe(node, window, {
        horizontal,
        size: () => 100,
        mouse: () => false,
        wheel: () => false,
        blocked: () => false,
        start: idle,
        move: idle,
        cancel: idle,
        release: () => released.push(name),
      });

    const outer = tracker(parent, () => parentHorizontal, "outer");
    const inner = tracker(row, () => true, "row");

    try {
      pointer(row, "pointerdown", 0, 0);
      pointer(row, "pointermove", 0, 40);
      pointer(row, "pointerup", 0, 40);
      expect(released).toEqual(["outer"]);

      pointer(row, "pointerdown", 0, 0);
      pointer(row, "pointermove", 40, 0);
      pointer(row, "pointerup", 40, 0);
      expect(released).toEqual(["outer", "row"]);

      parentHorizontal = true;
      pointer(row, "pointerdown", 0, 0);
      pointer(row, "pointermove", 40, 0);
      pointer(row, "pointerup", 40, 0);
      expect(released).toEqual(["outer", "row", "row"]);
    } finally {
      inner.dispose();
      outer.dispose();
      parent.remove();
    }
  },
);
