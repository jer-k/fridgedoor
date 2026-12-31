import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";
import { loadWorkbenchTheme } from "../../support/workbench-theme.ts";

const busyMonth = `${workbenchURL}OrchardMiniMonthExample/busy-days?bare`;

test("uses the Orchard palette for busy and selected dates and accepts touch navigation", async ({
  page,
}) => {
  await page.goto(busyMonth);
  await loadWorkbenchTheme(page, "calendar");
  await page.locator("html").evaluate((element) => {
    element.setAttribute("data-theme", "dark");
    element.style.setProperty("--fd-orchard-accent", "rgb(178, 221, 166)");
    element.style.setProperty("--fd-orchard-on-accent", "rgb(28, 41, 30)");
  });
  const november = page.getByRole("grid", { name: "November 2026" });
  const selected = november.getByRole("button", { name: "Thursday, November 5, 2026" });
  const quiet = november.getByRole("button", { name: "Friday, November 6, 2026" });

  await expect(selected).toHaveAccessibleDescription("Has events");
  await expect(selected).toHaveCSS("background-color", "rgb(178, 221, 166)");
  await expect(selected).toHaveCSS("min-width", "44px");
  await expect(selected).toHaveCSS("min-height", "44px");
  expect(await selected.evaluate((day) => getComputedStyle(day, "::after").borderTopColor)).toBe(
    "rgb(28, 41, 30)",
  );
  expect(await selected.evaluate((day) => getComputedStyle(day, "::after").content)).toBe('""');
  expect(await selected.evaluate((day) => getComputedStyle(day, "::after").backgroundColor)).toBe(
    "rgb(28, 41, 30)",
  );
  expect(await quiet.evaluate((day) => getComputedStyle(day, "::after").content)).not.toBe('""');
  await expect(november.getByRole("button", { name: "Sunday, November 1, 2026" })).toHaveAttribute(
    "aria-current",
    "date",
  );

  await page.getByRole("button", { name: "Next month" }).tap();
  const december = page.getByRole("grid", { name: "December 2026" });
  const busyDay = december.getByRole("button", { name: "Wednesday, December 2, 2026" });
  await expect(busyDay).toHaveAccessibleDescription("Has events");
  expect(await busyDay.evaluate((day) => getComputedStyle(day, "::after").backgroundColor)).toBe(
    "rgb(178, 221, 166)",
  );
  await busyDay.tap();
  await expect(december.getByRole("gridcell", { selected: true })).toContainText("2");
  await page.getByRole("button", { name: "Previous month" }).tap();
  await expect(november).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  const sunday = november.getByRole("columnheader", { name: "Sunday" });

  await expect(sunday).toHaveText("Sun", { useInnerText: true });
  await page.locator("html").evaluate((element) => {
    element.style.fontSize = "200%";
  });
  await expect(sunday).toHaveText("S", { useInnerText: true });
  await expect(november.getByRole("columnheader")).toHaveText(["S", "M", "T", "W", "T", "F", "S"], {
    useInnerText: true,
  });

  const gap = await selected.evaluate((day) => {
    const mark = getComputedStyle(day, "::after");
    const text = document.createRange();
    text.selectNodeContents(day);

    const dotTop =
      day.getBoundingClientRect().top +
      day.clientTop +
      day.clientHeight -
      parseFloat(mark.bottom) -
      parseFloat(mark.height);

    return dotTop - text.getBoundingClientRect().bottom;
  });

  expect(gap).toBeGreaterThan(0);
  expect(await november.evaluate((grid) => grid.scrollWidth)).toBeLessThanOrEqual(320);
});

test("keeps wall targets at narrow widths and follows RTL keyboard direction", async ({ page }) => {
  await page.setViewportSize({ width: 280, height: 750 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(busyMonth);
  await page.locator("html").evaluate((element) => {
    element.setAttribute("dir", "rtl");
    element.setAttribute("data-density", "wall");
  });
  const previous = page.getByRole("button", { name: "Previous month" });
  const next = page.getByRole("button", { name: "Next month" });
  const november = page.getByRole("grid", { name: "November 2026" });
  const selected = november.getByRole("button", { name: "Thursday, November 5, 2026" });
  const nextDay = november.getByRole("button", { name: "Friday, November 6, 2026" });

  await expect(previous).toBeInViewport({ ratio: 1 });
  await expect(next).toBeInViewport({ ratio: 1 });
  await expect(next).toHaveCSS("min-width", "56px");
  await expect(selected).toHaveCSS("min-height", "56px");
  await expect(selected).toHaveCSS("min-width", "56px");
  await expect(november).toHaveCSS("direction", "rtl");
  await expect(november).toHaveCSS("min-width", "392px");
  await expect(selected).toHaveCSS("animation-name", "none");
  await expect(selected).toHaveCSS("transition-duration", "0s");
  expect(
    await page.locator("html").evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBe(0);

  await selected.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(nextDay).toBeFocused();
  await expect(nextDay).toHaveCSS("outline-width", "3px");
  await page.keyboard.press("PageDown");
  const december = page.getByRole("grid", { name: "December 2026" });
  const decemberDay = december.getByRole("button", { name: "Sunday, December 6, 2026" });
  await expect(decemberDay).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(december.getByRole("gridcell", { selected: true })).toContainText("6");
});
