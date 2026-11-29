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
) {
  const box = await viewport.boundingBox();

  if (box === null) throw new Error("Swipe target is missing");
  const x = box.x + box.width * 0.6;
  const y = box.y + box.height * 0.55;

  if (input === "mouse") {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + box.width * distance, y);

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
        touchPoints: [{ x: x + (step * box.width * distance) / 8, y }],
      });
    }

    if (rest) await page.waitForTimeout(120);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}
