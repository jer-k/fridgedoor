import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { workbenchURL } from "../../playwright.config.ts";
import { drag, setReducedMotion } from "../support/browser-interactions.ts";

const fullyVisible = 0.99;

async function reminder(page: Page, variant: string) {
  await page.goto(`${workbenchURL}SwipeActionsExample/${variant}?bare`);
  const root = page.getByRole("region", { name: "Herb reminder" });
  const toggle = root.getByRole("button", { name: "Row actions" });
  await expect(toggle).toBeVisible({ timeout: 20_000 });

  return {
    root,
    toggle,
    row: root.getByRole("group", { name: "Reminder row" }),
    pin: root.getByRole("button", { name: "Pin", includeHidden: true }),
  };
}

test("keyboard users can reveal, close, and use the native actions", async ({ page }) => {
  await setReducedMotion(page, "reduce");
  const { toggle, pin } = await reminder(page, "closed");
  const trayId = await toggle.getAttribute("aria-controls");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.poll(() => pin.evaluate((element) => element.parentElement?.inert)).toBe(true);
  await expect(pin).not.toBeInViewport();

  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(await pin.evaluate((element) => element.parentElement?.id)).toBe(trayId);
  await expect(pin).toBeInViewport({ ratio: fullyVisible });
  await page.keyboard.press("Tab");
  await expect(pin).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
  await expect(pin).not.toBeInViewport();

  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText("Pinned");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("a touch swipe reveals the actions without activating one", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");
  const { row, toggle, pin } = await reminder(page, "closed");
  await drag(page, row, "touch", -0.4, true);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(pin).toBeInViewport({ ratio: fullyVisible });
  await expect(page.getByRole("status")).toBeEmpty();

  await pin.tap();
  await expect(page.getByRole("status")).toHaveText("Pinned");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("the reveal follows inherited RTL and a short drag returns to its snap", async ({ page }) => {
  const { row, toggle, pin, root } = await reminder(page, "rtl");
  await drag(page, row, "mouse", 0.08, true);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  await drag(page, row, "mouse", 0.36, true);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(pin).toBeInViewport({ ratio: fullyVisible });
  const pinX = await pin.evaluate((element) => element.getBoundingClientRect().x);
  const content = root.getByText("Water the herbs");
  const contentX = await content.evaluate((element) => element.getBoundingClientRect().x);
  expect(pinX).toBeLessThan(contentX);

  await drag(page, content, "mouse", -0.6, true);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("a vertical touch drag scrolls the containing list", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");
  const { row, toggle } = await reminder(page, "scrollable");
  const list = page.getByRole("region", { name: "Reminders" });
  await drag(page, row, "touch", -0.5, true, "vertical");
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("touch cancellation leaves the closed snap intact and allows another gesture", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Touch cancellation uses the Chromium DevTools Protocol");
  const { row, toggle } = await reminder(page, "closed");
  const box = await row.boundingBox();

  if (box === null) throw new Error("Reminder row is missing");
  const x = box.x + box.width * 0.6;
  const y = box.y + box.height * 0.5;
  const session = await page.context().newCDPSession(page);

  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x - box.width * 0.4, y }],
    });
    await expect(row).toHaveAttribute("data-swiping", "");
    await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await expect(row).not.toHaveAttribute("data-swiping");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  } finally {
    await session.detach();
  }

  await drag(page, row, "touch", -0.4, true);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
});
