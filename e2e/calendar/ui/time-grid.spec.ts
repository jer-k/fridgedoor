import { expect, test } from "@playwright/test";
import type { Locator } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";
import { loadWorkbenchTheme } from "../../support/workbench-theme.ts";
import { drag } from "../../support/browser-interactions.ts";

const monday = "Monday, November 2, 2026";

function scrollTop(schedule: Locator) {
  return schedule.evaluate((element) => element.scrollTop);
}

async function expectNoHorizontalOverflow(grid: Locator) {
  for (const part of ["frame", "day-band", "scroller"]) {
    await expect
      .poll(() =>
        grid
          .locator(`[data-part="${part}"]`)
          .evaluate((element) => element.scrollWidth - element.clientWidth),
      )
      .toBeLessThanOrEqual(0);
  }
}

/** Measure the actual clip through the scroller and the page viewport. */
async function expectNowLineInsideScroller(schedule: Locator, axes: "vertical" | "both") {
  await expect
    .poll(() =>
      schedule.evaluate(async (scroller) => {
        const line = scroller.querySelector('[data-part="now-line"]');

        if (line === null) return { marker: null };

        const entry = await new Promise<IntersectionObserverEntry | undefined>((resolve) => {
          const observer = new IntersectionObserver(([entry]) => {
            observer.disconnect();
            resolve(entry);
          });

          observer.observe(line);
        });

        const marker = entry?.boundingClientRect ?? line.getBoundingClientRect();
        const intersection = entry?.intersectionRect ?? new DOMRect();
        const bounds = scroller.getBoundingClientRect();
        const top = bounds.top + scroller.clientTop;
        const left = bounds.left + scroller.clientLeft;

        return {
          marker: marker.toJSON(),
          intersection: intersection.toJSON(),
          scroller: {
            rect: bounds.toJSON(),
            clientTop: scroller.clientTop,
            clientLeft: scroller.clientLeft,
            clientWidth: scroller.clientWidth,
            clientHeight: scroller.clientHeight,
            scrollLeft: scroller.scrollLeft,
            scrollTop: scroller.scrollTop,
          },
          outsideClientBounds: {
            top: Math.max(0, top - marker.top),
            right: Math.max(0, marker.right - left - scroller.clientWidth),
            bottom: Math.max(0, marker.bottom - top - scroller.clientHeight),
            left: Math.max(0, left - marker.left),
          },
          visible: intersection.width > 0 && intersection.height > 0,
          clippedVertically: marker.height - intersection.height > 0.5,
          clippedHorizontally: marker.width - intersection.width > 1,
        };
      }),
    )
    .toEqual(
      expect.objectContaining({
        visible: true,
        clippedVertically: false,
        ...(axes === "both" && { clippedHorizontally: false }),
      }),
    );
}

for (const scenario of [
  { name: "seven days on a portrait tablet", caseId: "now-line", width: 820, height: 1180 },
  { name: "three days on a portrait phone", caseId: "narrow", width: 390, height: 844 },
]) {
  test.describe(scenario.name, () => {
    test.use({ viewport: { width: scenario.width, height: scenario.height } });

    test("fit and scroll back to now without moving the page", async ({ page }) => {
      await page.goto(`${workbenchURL}TimeGridExample/${scenario.caseId}?bare`);
      await page.addStyleTag({
        content: "[data-calendar-root] { inline-size: calc(100% - 0.75px); }",
      });
      const grid = page.getByRole("region", { name: "Week calendar", exact: true });
      const schedule = grid.getByRole("region", { name: "Calendar schedule" });

      await expect(grid.getByRole("button", { name: monday, exact: true })).toHaveAttribute(
        "aria-current",
        "date",
      );
      await expectNowLineInsideScroller(schedule, "vertical");
      const initial = await scrollTop(schedule);
      expect(initial).toBeGreaterThan(300);
      const pageScroll = await page.evaluate(() => [window.scrollX, window.scrollY]);
      const scheduleScrollLeft = await schedule.evaluate((element) => element.scrollLeft);

      await schedule.evaluate((element) => {
        element.scrollTop = 0;
      });
      await expect(schedule.locator('[data-part="now-line"]')).not.toBeInViewport();
      await grid.getByRole("button", { name: "Scroll to now" }).tap();
      await expectNowLineInsideScroller(schedule, "both");
      await expect.poll(() => scrollTop(schedule)).toBe(initial);
      expect(await schedule.evaluate((element) => element.scrollLeft)).toBe(scheduleScrollLeft);
      expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual(pageScroll);

      await expectNoHorizontalOverflow(grid);
    });
  });
}

test.describe("a portrait phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("can tap a slot and an event on the last day", async ({ page }) => {
    await page.goto(`${workbenchURL}TimeGridExample/narrow?bare`);
    const grid = page.getByRole("region", { name: "Week calendar", exact: true });
    const column = grid.getByRole("group", { name: monday, exact: true });
    const slot = column.getByRole("button", { name: `10:30 AM, ${monday}`, exact: true });
    const event = column.getByRole("button", { name: /Library volunteer shift/ });

    await expectNoHorizontalOverflow(grid);
    await expect(slot).toBeInViewport({ ratio: 1 });
    expect((await slot.boundingBox())?.width).toBeGreaterThanOrEqual(44);
    await slot.tap();
    await expect(slot).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("status")).toHaveText("2026-11-02T18:30:00Z");

    await expect(event).toBeInViewport({ ratio: 1 });
    await event.tap();
    await expect(page.getByRole("status")).toHaveText("Library volunteer shift");
  });
});

test("slot and overflow buttons work with touch and roving keyboard focus", async ({ page }) => {
  await page.goto(`${workbenchURL}TimeGridExample/multi-day?bare`);
  const grid = page.getByRole("region", { name: "Week calendar", exact: true });
  const overflow = grid.getByRole("button", { name: `+1 more, ${monday}` });
  const slot = grid.getByRole("button", { name: `10:30 AM, ${monday}` });

  await expect(grid.getByRole("button", { name: monday, exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(grid.getByRole("button", { name: "All day, Grandparents visiting" })).toBeInViewport(
    { ratio: 1 },
  );
  await expect(overflow).toBeInViewport({ ratio: 1 });
  await overflow.tap();
  await expect(page.getByRole("status")).toHaveText("2026-11-02 · 1 more");

  await slot.press("ArrowRight");
  const next = grid.getByRole("button", { name: "10:30 AM, Tuesday, November 3, 2026" });
  await expect(next).toBeFocused();
  await next.press("Space");
  await expect(next).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status")).toHaveText("2026-11-03T18:30:00Z");
});

test("fold rows line up and expose their elapsed events and offsets", async ({ page }) => {
  await page.goto(`${workbenchURL}TimeGridExample/fall-back?bare`);
  const early = page.getByRole("button", { name: /Early bakery run/ });
  const late = page.getByRole("button", { name: /Late bakery run/ });

  await expect(
    page.getByRole("button", { name: "1:50 AM GMT-7 – 1:10 AM GMT-8, Fall-back walk" }),
  ).toBeVisible();
  const first = await early.boundingBox();
  const second = await late.boundingBox();
  expect(first?.y).toBe(second?.y);
  expect(first?.x).not.toBe(second?.x);
  await expect(early).toHaveCSS("min-height", "44px");
});

test("a skipped wall-clock slot emits the first instant after the gap", async ({ page }) => {
  await page.goto(`${workbenchURL}TimeGridExample/spring-forward?bare`);
  const grid = page.getByRole("region", { name: "Day calendar", exact: true });
  const slot = grid.getByRole("button", { name: "2:30 AM, Sunday, March 8, 2026", exact: true });
  await slot.tap();
  await expect(slot).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status")).toHaveText("2026-03-08T10:00:00Z");
});

test("an uncoloured timed event has an opaque surface background", async ({ page }) => {
  await page.goto(`${workbenchURL}TimeGridExample/wall-density?bare`);
  await loadWorkbenchTheme(page, "calendar");

  const grid = page.getByRole("region", { name: "Week calendar", exact: true });
  const event = grid.getByRole("button", { name: /Library volunteer shift/ });
  const surface = await grid.evaluate((element) => getComputedStyle(element).backgroundColor);

  expect(surface).not.toBe("rgba(0, 0, 0, 0)");
  await expect(event).toHaveCSS("background-color", surface);
});

test("wall slots have at least a 56px touchscreen target", async ({ page }) => {
  await page.goto(`${workbenchURL}TimeGridExample/wall-density?bare`);
  await loadWorkbenchTheme(page, "calendar");
  const slot = page.getByRole("button", { name: `10:30 AM, ${monday}` });

  await expect(slot).toHaveCSS("min-height", "56px");
  const bounds = await slot.boundingBox();
  expect(bounds?.height).toBeGreaterThanOrEqual(56);
  expect(bounds?.width).toBeGreaterThanOrEqual(56);
});

test("keeps the weekday and time slot focused through keyboard week paging", async ({ page }) => {
  await page.goto(`${workbenchURL}WeekPagerExample/time-grid?bare`);

  const pager = page.getByRole("region", { name: "Calendar weeks" });

  const slot = (day: number) =>
    pager.getByRole("button", { name: `10:30 AM, Monday, November ${day}, 2026` });

  await slot(2).focus();
  await page.keyboard.press("PageDown");
  await expect(slot(9)).toBeFocused();
  await page.keyboard.press("PageDown");
  await expect(slot(16)).toBeFocused();
  await page.keyboard.press("PageUp");
  await expect(slot(9)).toBeFocused();
});

test("a vertical touch scroll stays on the week and a horizontal swipe pages", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Touch drag uses the Chromium DevTools Protocol");
  await page.goto(`${workbenchURL}WeekPagerExample/time-grid?bare`);
  const pager = page.getByRole("region", { name: "Calendar weeks" });
  const current = pager.getByRole("region", { name: "Week of 2026-11-01" });
  const schedule = current.getByRole("region", { name: "Calendar schedule" });

  await expect(current).toBeVisible();
  await expect.poll(() => scrollTop(schedule)).toBeGreaterThan(300);
  const initial = await scrollTop(schedule);

  await drag(page, schedule, "touch", -0.36, true, "vertical");
  await expect.poll(() => scrollTop(schedule)).toBeGreaterThan(initial + 70);
  await expect(pager.getByRole("status")).toBeEmpty();

  await drag(page, schedule, "touch", -0.45, true);
  await expect(pager.getByRole("status")).toHaveText("Week of 2026-11-08");
  await expect(pager.getByRole("region", { name: "Week of 2026-11-08" })).toBeVisible();
  await expect(current).toHaveCount(0);
});
