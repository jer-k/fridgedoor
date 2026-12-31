import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test("shows full events when wide and count-first day controls on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto(`${workbenchURL}MonthGridExample/busy?bare`);

  const grid = page.getByRole("grid", { name: "April 2026" });

  const day = grid.getByRole("button", {
    name: /^Wednesday, April 8, 2026, 4 events$/,
  });

  const occurrence = grid.getByRole("button", { name: /^Swim practice, 12:00 PM/ });
  const overflow = grid.getByRole("button", { name: "2 more events, Wednesday, April 8, 2026" });

  await expect(occurrence).toHaveCSS("min-width", "44px");
  await expect(overflow).toHaveText("+2 more");
  await expect(grid.getByRole("button", { name: /^Piano lesson/ })).toHaveCount(0);
  await occurrence.tap();
  await expect(occurrence).toHaveAttribute("aria-pressed", "true");
  await overflow.tap();
  await expect(page.getByRole("status")).toHaveText("More events · 2026-04-08");

  await page.setViewportSize({ width: 320, height: 800 });
  await expect(occurrence).toBeHidden();
  await expect(overflow).toBeHidden();
  await expect(day.locator(".fd-month-grid-date-count")).toHaveText("4");
  await expect(day).toHaveCSS("min-height", "58px");
  await day.tap();
  await expect(day).toHaveAttribute("data-selected", "");
  await expect(day).not.toHaveCSS("box-shadow", "none");

  const number = day.locator(".fd-month-grid-date");
  await expect(number).toHaveCSS("box-shadow", "none");
  await expect(number).toHaveCSS("text-decoration-line", "underline");
  await expect
    .poll(() => grid.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBeLessThanOrEqual(0);
});

test("keeps a visible roving focus through keyboard paging with reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${workbenchURL}MonthGridExample/controlled?bare`);

  const dateButton = (name: RegExp) => page.getByRole("button", { name });

  const today = dateButton(/^Wednesday, April 8, 2026/);
  const thursday = dateButton(/^Thursday, April 9, 2026$/);
  const nextMonth = dateButton(/^Saturday, May 9, 2026$/);

  await expect(today).toHaveAttribute("tabindex", "0");
  await today.focus();
  await page.keyboard.press("ArrowRight");
  await expect(thursday).toBeFocused();
  await expect(thursday).toHaveCSS("outline-style", "solid");
  await expect(today).toHaveAttribute("tabindex", "-1");
  await expect(today).toHaveAttribute("aria-current", "date");
  await page.keyboard.press("PageDown");
  await expect(page.getByRole("grid", { name: "May 2026" })).toBeVisible();
  await expect(nextMonth).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("gridcell", { selected: true })).toContainText("9");
});

test("uses Orchard wall sizing and preserves continuation geometry in both colour schemes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1370, height: 1024 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${workbenchURL}MonthGridExample/wall?bare`);

  const grid = page.getByRole("grid", { name: "April 2026" });
  const first = grid.getByRole("button", { name: /^Coastal road trip, All day/ });
  const continuation = grid.getByRole("button", { name: /^Coastal road trip, Continues/ });
  const startDay = grid.getByRole("button", { name: /^Friday, April 3, 2026/ });

  const daySize = await startDay.evaluate((button) =>
    parseFloat(getComputedStyle(button).fontSize),
  );

  expect(daySize).toBeCloseTo(22.84, 1);
  await expect(first).toHaveCSS("font-weight", "600");
  await expect(grid).toHaveCSS("background-color", "rgb(255, 254, 250)");
  await expect(grid.getByRole("columnheader")).toHaveCount(7);
  await expect(grid.getByRole("rowheader")).toHaveCount(0);
  await expect(first).toHaveCSS("min-height", "56px");
  await expect(first).toHaveAttribute("data-continues-after", "");
  await expect(continuation).toHaveAttribute("data-continues-before", "");
  expect((await first.boundingBox())?.width).toBeGreaterThan(
    (await startDay.boundingBox())?.width ?? 0,
  );

  const selectedToday = grid.getByRole("button", {
    name: /^Wednesday, April 8, 2026/,
  });

  await expect(selectedToday.locator(".fd-month-grid-date")).not.toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(grid).toHaveCSS("background-color", "rgb(45, 42, 37)");
  await expect(grid).toHaveCSS("color", "rgb(244, 239, 228)");
});
