import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { workbenchURL } from "../playwright.config.ts";

const monday = "Monday, November 2, 2026";

const tuesday = "Tuesday, November 3, 2026";

const saturday = "Saturday, November 7, 2026";

async function openPager(page: Page, name: string) {
  await page.goto(`${workbenchURL}PagerExample/${name}?bare`);
  const root = page.getByRole("region", { name: "Day calendar" });
  const viewport = root.getByRole("group", { name: "Calendar pages" });
  await expect(root.getByRole("heading", { name: monday })).toBeVisible({ timeout: 20_000 });

  return { root, viewport };
}

async function drag(
  page: Page,
  viewport: Locator,
  input: "touch" | "mouse",
  horizontal: number,
  vertical: number,
  pauseBeforeRelease = false,
) {
  const box = await viewport.boundingBox();

  if (box === null) throw new Error("Pager viewport is missing");
  const x = box.x + box.width * 0.65;
  const y = box.y + box.height * 0.55;

  if (input === "touch") {
    const session = await page.context().newCDPSession(page);

    try {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });

      for (let step = 1; step <= 8; step++) {
        await session.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            {
              x: x + (box.width * horizontal * step) / 8,
              y: y + (box.height * vertical * step) / 8,
            },
          ],
        });
      }

      if (pauseBeforeRelease) await page.waitForTimeout(110);
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally {
      await session.detach();
    }
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + box.width * horizontal, y + box.height * vertical, { steps: 8 });

    if (pauseBeforeRelease) await page.waitForTimeout(110);
    await page.mouse.up();
  }
}

test("a swipe advances one page and announces its date", async ({ page, browserName }) => {
  const { root, viewport } = await openPager(
    page,
    browserName === "chromium" ? "unbounded" : "mouse",
  );

  await expect(root.getByRole("status")).toBeEmpty();
  await drag(page, viewport, browserName === "chromium" ? "touch" : "mouse", -0.45, 0);
  await expect(root.getByRole("heading", { name: tuesday })).toBeVisible();
  await expect(root.getByRole("status")).toHaveText(tuesday);
  await expect(root).not.toHaveAttribute("data-settling");
});

test("a short drag settles back to the current page", async ({ page, browserName }) => {
  const { root, viewport } = await openPager(
    page,
    browserName === "chromium" ? "unbounded" : "mouse",
  );

  await drag(page, viewport, browserName === "chromium" ? "touch" : "mouse", -0.1, 0, true);
  await expect(root).toHaveAttribute("data-settling", "");
  await expect(root).not.toHaveAttribute("data-settling");
  const heading = root.getByRole("heading", { name: monday });
  await expect(heading).toBeVisible();
  await expect(root.getByRole("status")).toBeEmpty();
  const viewportBox = await viewport.boundingBox();
  const headingBox = await heading.boundingBox();
  expect(headingBox?.x).toBeCloseTo((viewportBox?.x ?? 0) + 1, 0);
});

test("native buttons page and disable at the bounds", async ({ page }) => {
  const { root } = await openPager(page, "bounded");
  const previous = root.getByRole("button", { name: "Previous day" });
  const next = root.getByRole("button", { name: "Next day" });
  await expect(previous).toBeDisabled();

  for (const label of [
    tuesday,
    "Wednesday, November 4, 2026",
    "Thursday, November 5, 2026",
    "Friday, November 6, 2026",
  ]) {
    await next.tap();
    await expect(root.getByRole("heading", { name: label })).toBeVisible();
  }

  await expect(root.getByRole("heading", { name: saturday })).toHaveCount(0);
  await expect(next).toBeDisabled();
  await expect(previous).toBeEnabled();
  await previous.tap();
  await expect(next).toBeEnabled();
  await expect(root.getByRole("heading", { name: "Thursday, November 5, 2026" })).toBeVisible();
});

test("vertical scrolling stays inside the current schedule", async ({ page, browserName }) => {
  const { root, viewport } = await openPager(page, "unbounded");
  const schedule = root.getByRole("region", { name: "Daily schedule" });

  if (browserName === "chromium") {
    await drag(page, viewport, "touch", 0, -0.4);
  } else {
    await schedule.hover();
    await page.mouse.wheel(0, 250);
  }

  await expect.poll(() => schedule.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect(root.getByRole("heading", { name: monday })).toBeVisible();
  await expect(root.getByRole("status")).toBeEmpty();
});

test("a horizontal trackpad burst moves live and requests exactly one page", async ({ page }) => {
  const { root, viewport } = await openPager(page, "unbounded");
  await viewport.hover();
  await page.mouse.wheel(100, 0);
  await expect(root).toHaveAttribute("data-swiping", "");
  await page.mouse.wheel(150, 0);
  await expect(root.getByRole("status")).toHaveText(tuesday);
  await expect(root).not.toHaveAttribute("data-settling");
  await expect(root.getByRole("heading", { name: tuesday })).toBeVisible();
});

test("mouse opt-in pages instantly with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { root, viewport } = await openPager(page, "mouse");
  await drag(page, viewport, "mouse", -0.45, 0);
  const heading = root.getByRole("heading", { name: tuesday });
  await expect(heading).toBeVisible();
  await expect(root.getByRole("status")).toHaveText(tuesday);
  await expect(root).not.toHaveAttribute("data-settling");
  const viewportBox = await viewport.boundingBox();
  const headingBox = await heading.boundingBox();
  expect(headingBox?.x).toBeCloseTo((viewportBox?.x ?? 0) + 1, 0);
});
