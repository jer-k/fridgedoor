import type { Locator, Page } from "@playwright/test";

export function asked(page: Page, kind: "discard" | "close" = "discard") {
  const question = page.getByRole("alertdialog", {
    name: kind === "discard" ? "Discard your changes?" : "Close without retrying?",
  });

  return {
    question,
    keep: question.getByRole("button", { name: "Keep editing" }),
    discard: question.getByRole("button", { name: "Discard" }),
    close: question.getByRole("button", { name: "Close anyway" }),
  };
}

export async function measure(target: Locator) {
  const box = await target.boundingBox();

  if (box === null) throw new Error("The element isn't drawn");

  return box;
}

async function beside(page: Page, sheet: Locator) {
  return (await measure(sheet)).width < (page.viewportSize()?.width ?? 0) - 1;
}

/**
 * Drags the sheet toward its edge, from its padding above the heading or from a
 * point in its content. Chromium drags a finger and WebKit a mouse.
 */
export async function swipe(page: Page, sheet: Locator, browserName: string, from?: Locator) {
  const box = await measure(sheet);
  const side = await beside(page, sheet);
  const content = from === undefined ? undefined : await measure(from);

  const start =
    content === undefined
      ? { x: box.x + 8, y: box.y + 8 }
      : { x: content.x + content.width + 20, y: content.y + content.height / 2 };

  const distance = (side ? box.width : box.height) * 0.6;

  const point = (step: number) => ({
    x: start.x + (side ? (distance * step) / 10 : 0),
    y: start.y + (side ? 0 : (distance * step) / 10),
  });

  if (browserName === "webkit") {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();

    for (let step = 1; step <= 10; step++) await page.mouse.move(point(step).x, point(step).y);
    await page.mouse.up();

    return;
  }

  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(0)] });

  for (let step = 1; step <= 10; step++) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [point(step)],
    });
  }

  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
}

export async function tapOutside(page: Page, panel: Locator) {
  const { x, y, width, height } = await measure(panel);

  if (x > 0) await page.touchscreen.tap(x / 2, y + height / 2);
  else await page.touchscreen.tap(x + width / 2, y / 2);
}

export const ways = {
  Escape: (page: Page) => page.keyboard.press("Escape"),
  "the X": (_: Page, sheet: Locator) =>
    sheet.getByRole("button", { name: "Close", exact: true }).tap(),
  "a tap outside": tapOutside,
  "a swipe": swipe,
};

/**
 * Hands the test Android's Back. Call it before the page loads, in a test whose
 * user agent is Android's and whose browser is Chromium.
 */
export async function captureBack(page: Page) {
  await page.addInitScript({
    content: `const watchers = [];
      window.CloseWatcher = class extends window.CloseWatcher {
        constructor() { super(); watchers.push(this); }
      };
      window.goBack = () => watchers.at(-1)?.requestClose();`,
  });

  return () => page.evaluate("window.goBack()");
}
