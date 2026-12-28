import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";
import { loadWorkbenchTheme } from "../../support/workbench-theme.ts";
import { drag, setReducedMotion } from "../../support/browser-interactions.ts";

test("renders month lanes at wall density without horizontal overflow", async ({ page }) => {
  await page.goto(`${workbenchURL}MonthExample/wall-density?bare`);
  await loadWorkbenchTheme(page, "calendar");
  const grid = page.getByRole("grid", { name: "November 2026" });
  const first = grid.getByRole("button", { name: /Coastal road trip, All day/ });
  const second = grid.getByRole("button", { name: /Coastal road trip, Continues/ });
  const day = grid.getByRole("button", { name: "Friday, November 6, 2026", exact: true });

  await expect(first).toHaveAttribute("data-continues-after", "");
  await expect(second).toHaveAttribute("data-continues-before", "");
  await expect(first).toHaveCSS("min-height", "56px");
  await expect(grid).toHaveCSS("font-size", "22px");
  expect((await first.boundingBox())?.width).toBeGreaterThan((await day.boundingBox())?.width ?? 0);
  await expect
    .poll(() => grid.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBeLessThanOrEqual(0);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(grid).toHaveCSS("color-scheme", "dark");
});

test("navigates the roving days by keyboard and preserves focus when paging", async ({ page }) => {
  await page.goto(`${workbenchURL}MonthExample/empty?bare`);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const sunday = button("Sunday, November 1, 2026");

  await expect(sunday).toHaveAttribute("tabindex", "0");
  await sunday.focus();
  await page.keyboard.press("ArrowRight");
  await expect(button("Monday, November 2, 2026")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(button("Monday, November 9, 2026")).toBeFocused();
  await page.keyboard.press("End");
  await expect(button("Saturday, November 14, 2026")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(button("Sunday, November 8, 2026")).toBeFocused();
  await page.keyboard.press("PageDown");
  await expect(button("Tuesday, December 8, 2026")).toBeFocused();
  await page.keyboard.press("PageUp");
  await expect(button("Sunday, November 8, 2026")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText("2026-11-08");
});

test("exposes overflow and the mini-month's busy day to touch and assistive technology", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}MonthExample/dense-overflow?bare`);
  await page.getByRole("button", { name: /^2 more events/ }).tap();
  await expect(page.getByRole("status")).toHaveText("More events · 2026-11-01");

  await page.goto(`${workbenchURL}MiniMonthExample/busy-days?bare`);
  const busy = page.getByRole("button", { name: "Thursday, November 5, 2026" });
  await expect(busy).toHaveAccessibleDescription("Has events");
  await expect(page.getByRole("gridcell", { selected: true })).toContainText("5");
  await expect(page.getByRole("button", { name: "Sunday, November 1, 2026" })).toHaveAttribute(
    "aria-current",
    "date",
  );

  await page.getByRole("button", { name: "Next month" }).tap();
  await expect(page.getByRole("grid", { name: "December 2026" })).toBeVisible();
  await page.getByRole("button", { name: "Wednesday, December 2, 2026" }).tap();
  await expect(page.getByRole("gridcell", { selected: true })).toContainText("2");
});

test("swipes between plain month pages", async ({ page, browserName }) => {
  await page.goto(`${workbenchURL}MonthPagerExample/swipe?bare`);
  await setReducedMotion(page, "reduce");
  const viewport = page.getByRole("group", { name: "Calendar months" });
  const november = viewport.getByRole("grid", { name: "November 2026" });

  await expect(november).toBeVisible();

  if (browserName === "chromium") {
    await drag(page, viewport, "touch", -0.45, true);
  } else {
    const header = november.getByRole("columnheader", { name: "Thursday" });
    const box = await header.boundingBox();
    const viewportBox = await viewport.boundingBox();

    if (box === null || viewportBox === null) throw new Error("Missing calendar header");

    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - viewportBox.width * 0.45, y, { steps: 8 });
    await page.mouse.up();
  }

  await expect(viewport.getByRole("grid", { name: "December 2026" })).toBeInViewport();
  await expect(november).toHaveCount(0);
});
