import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

export async function finishSettle(page: Page, root: Locator) {
  for (let frame = 0; frame < 60; frame++) {
    await page.clock.runFor(16);

    if ((await root.getAttribute("data-settling")) === null) return;
  }

  throw new Error("Target did not finish settling within 60 frames");
}

export async function setReducedMotion(page: Page, reducedMotion: "reduce" | "no-preference") {
  await page.emulateMedia({ reducedMotion });
  await expect
    .poll(() => page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches))
    .toBe(reducedMotion === "reduce");
}

export async function drag(
  page: Page,
  viewport: Locator,
  input: "touch" | "mouse",
  distance: number,
  rest = false,
  axis: "horizontal" | "vertical" = "horizontal",
) {
  const box = await viewport.boundingBox();

  if (box === null) throw new Error("Swipe target is missing");
  const x = box.x + box.width * 0.6;
  const y = box.y + box.height * 0.55;
  const dx = axis === "horizontal" ? box.width * distance : 0;
  const dy = axis === "vertical" ? box.height * distance : 0;

  if (input === "mouse") {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy);

    if (rest) await page.waitForTimeout(120);
    await page.mouse.up();

    return;
  }

  const session = await page.context().newCDPSession(page);

  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });

    for (let step = 1; step <= 8; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + (step * dx) / 8, y: y + (step * dy) / 8 }],
      });
    }

    if (rest) await page.waitForTimeout(120);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}
