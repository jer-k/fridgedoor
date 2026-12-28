import { expect, test } from "../support/browser-test.ts";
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

for (const variant of ["open", "open-rtl"]) {
  test(`${variant} keeps the row readable and actions reachable on a narrow phone`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const { root, toggle, row, pin } = await reminder(page, variant);
    const content = root.getByText("Water the herbs");
    const snooze = root.getByRole("button", { name: "Snooze" });
    await expect(toggle).toBeInViewport({ ratio: fullyVisible });
    await expect(pin).toBeInViewport({ ratio: fullyVisible });
    await expect(snooze).toBeInViewport({ ratio: fullyVisible });
    const toggleBottom = await toggle.evaluate((element) => element.getBoundingClientRect().bottom);
    expect(
      await row.evaluate((element) => element.getBoundingClientRect().top),
    ).toBeGreaterThanOrEqual(toggleBottom);

    await page.setViewportSize({ width: 232, height: 640 });
    expect(
      await content.evaluate((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);

        return text.getClientRects().length;
      }),
    ).toBeLessThanOrEqual(2);
    await expect(pin).toBeInViewport({ ratio: fullyVisible });
    await expect(snooze).not.toBeInViewport({ ratio: fullyVisible });
    await snooze.focus();
    await expect(snooze).toBeFocused();
    await expect(snooze).toBeInViewport({ ratio: fullyVisible });
    await page.keyboard.press("Shift+Tab");
    await expect(pin).toBeFocused();
    await expect(pin).toBeInViewport({ ratio: fullyVisible });
    await page.keyboard.press("Tab");
    await expect(snooze).toBeFocused();
    await expect(snooze).toBeInViewport({ ratio: fullyVisible });
  });
}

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

test("touch can close the tray from a button without activating it", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");
  const { toggle, pin } = await reminder(page, "open");
  await expect(pin).toBeInViewport({ ratio: fullyVisible });
  await drag(page, pin, "touch", 1.25, true);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("status")).toBeEmpty();

  await toggle.tap();
  await pin.tap();
  await expect(page.getByRole("status")).toHaveText("Pinned");
});

test("a consumer can reserve an action button for its own gestures", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");
  const { toggle, pin } = await reminder(page, "ignored-action");
  await drag(page, pin, "touch", 1.25, true);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("status")).toBeEmpty();

  await pin.tap();
  await expect(page.getByRole("status")).toHaveText("Pinned");
});

test("an overflowing tray scrolls both ways without closing", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");
  const { root, toggle, pin } = await reminder(page, "open");
  await root.evaluate((element) => element.style.setProperty("inline-size", "232px"));
  const snooze = root.getByRole("button", { name: "Snooze" });
  const scrollLeft = () => pin.evaluate((element) => element.parentElement?.scrollLeft ?? 0);

  await drag(page, pin, "touch", -0.9, true);
  await expect(snooze).toBeInViewport({ ratio: fullyVisible });
  const scrolled = await scrollLeft();
  expect(scrolled).toBeGreaterThan(0);

  await drag(page, snooze, "touch", 0.9, true);
  await expect.poll(scrollLeft).toBeLessThan(scrolled);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("status")).toBeEmpty();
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

test("a vertical Pager and a nested swipe row each handle their own axis", async ({
  page,
  browserName,
}) => {
  await setReducedMotion(page, "reduce");
  await page.goto(`${workbenchURL}PagedSwipeActionsExample/vertical?bare`);
  const pager = page.getByRole("region", { name: "Reminder pages" });
  const row = pager.getByRole("group", { name: "Reminder row" });
  const toggle = pager.getByRole("button", { name: "Row actions" });
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  const input = browserName === "chromium" ? "touch" : "mouse";

  await drag(page, row, input, -0.4, true);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  await drag(page, row, input, -0.6, true, "vertical");
  await expect(pager.getByRole("heading", { name: "Tomorrow's reminders" })).toBeInViewport();
});

test("a vertical touch drag on a visible action reaches the enclosing Pager", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");
  await setReducedMotion(page, "reduce");
  await page.goto(`${workbenchURL}PagedSwipeActionsExample/vertical?bare`);
  const pager = page.getByRole("region", { name: "Reminder pages" });
  await pager.getByRole("button", { name: "Row actions" }).tap();
  const pin = pager.getByRole("button", { name: "Pin" });
  await expect(pin).toBeInViewport({ ratio: fullyVisible });
  await drag(page, pin, "touch", -1, true, "vertical");
  await expect(pager.getByRole("heading", { name: "Tomorrow's reminders" })).toBeInViewport();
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
