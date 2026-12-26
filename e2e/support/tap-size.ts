import type { Locator } from "@playwright/test";

/**
 * The side of the square around an element's center where a touch reaches it, in CSS pixels. Hit
 * testing stops short of the far edge by up to a pixel on each side, so that is added back.
 */
export const tapSize = (locator: Locator) =>
  locator.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
    const { x, y, width, height } = element.getBoundingClientRect();
    const center = { x: x + width / 2, y: y + height / 2 };
    let reach = 0;

    const hits = (distance: number) =>
      [-distance, distance].every(
        (offset) =>
          element.contains(document.elementFromPoint(center.x + offset, center.y)) &&
          element.contains(document.elementFromPoint(center.x, center.y + offset)),
      );

    while (hits(reach + 0.5) && reach < 100) reach += 0.5;

    return Math.ceil(reach * 2) + 2;
  });
