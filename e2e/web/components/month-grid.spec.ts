import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test("fits a phone and exposes busy-day controls to touch", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`${workbenchURL}MonthGridExample/controlled?bare`);

  const grid = page.getByRole("grid", { name: "April 2026" });
  const day = grid.getByRole("button", { name: "Wednesday, April 8, 2026", exact: true });
  const occurrence = grid.getByRole("button", { name: /^Swim practice, 12:00 PM/ });
  const overflow = grid.getByRole("button", { name: "2 more events, Wednesday, April 8, 2026" });

  await expect(day).toHaveCSS("min-height", "44px");
  await expect(occurrence).toHaveCSS("min-width", "44px");
  await expect(overflow).toHaveCSS("min-height", "44px");
  await expect(overflow).toHaveText("+2 more");
  await expect
    .poll(() =>
      overflow.evaluate(
        (button) =>
          button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight,
      ),
    )
    .toBe(true);
  await expect
    .poll(() => grid.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBeLessThanOrEqual(0);
  await expect(grid.getByRole("button", { name: /^Family dinner/ })).toHaveCount(0);

  await occurrence.tap();
  await expect(occurrence).toHaveAttribute("aria-pressed", "true");
  await overflow.tap();
  await expect(page.getByRole("status")).toHaveText("More events · 2026-04-08");
});

test("keeps a visible roving focus through keyboard paging with reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${workbenchURL}MonthGridExample/controlled?bare`);

  const dateButton = (name: string) => page.getByRole("button", { name, exact: true });
  const today = dateButton("Wednesday, April 8, 2026");
  const thursday = dateButton("Thursday, April 9, 2026");
  const nextMonth = dateButton("Saturday, May 9, 2026");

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
  await page.goto(`${workbenchURL}AppMonthGrid/wall?bare`);

  const grid = page.getByRole("grid", { name: "April 2026" });
  const first = grid.getByRole("button", { name: /^Coastal road trip, All day/ });
  const continuation = grid.getByRole("button", { name: /^Coastal road trip, Continues/ });
  const startDay = grid.getByRole("button", { name: "Friday, April 3, 2026", exact: true });

  await expect(grid).toHaveCSS("font-size", "22px");
  await expect(grid).toHaveCSS("background-color", "rgb(255, 254, 250)");
  await expect(grid.getByRole("rowheader")).toHaveCount(5);
  await expect(first).toHaveCSS("min-height", "56px");
  await expect(first).toHaveAttribute("data-continues-after", "");
  await expect(continuation).toHaveAttribute("data-continues-before", "");
  expect((await first.boundingBox())?.width).toBeGreaterThan(
    (await startDay.boundingBox())?.width ?? 0,
  );

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(grid).toHaveCSS("background-color", "rgb(45, 42, 37)");
  await expect(grid).toHaveCSS("color", "rgb(244, 239, 228)");
});
