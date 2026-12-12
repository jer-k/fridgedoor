import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const exampleURL = `${workbenchURL}DateNavigatorExample/`;

test("retains keyboard focus as the parent changes the range and disables controls", async ({
  page,
}) => {
  await page.goto(`${exampleURL}week?bare`);
  const heading = page.getByRole("heading", { name: "December 7–13, 2026" });
  const previous = page.getByRole("button", { name: "Previous week" });
  const next = page.getByRole("button", { name: "Next week" });
  const today = page.getByRole("button", { name: "Today" });

  await expect(heading).toBeVisible();
  await previous.focus();
  await page.keyboard.press("Enter");
  const first = page.getByRole("heading", { name: "November 30–December 6, 2026" });
  await expect(first).toBeVisible();
  await expect(previous).toBeFocused();
  await expect(previous).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(first).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
  await page.keyboard.press("Space");
  await expect(heading).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.getByRole("heading", { name: "December 14–20, 2026" })).toBeVisible();
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByRole("heading", { name: "December 14–20, 2026" })).toBeVisible();

  await page.emulateMedia({ forcedColors: "active" });

  if (await page.evaluate(() => matchMedia("(forced-colors: active)").matches)) {
    await expect(next).toHaveCSS("border-style", "dashed");
    await expect(previous).toHaveCSS("border-style", "solid");
  }

  await page.keyboard.press("Tab");
  await expect(today).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading).toBeVisible();
  await expect(today).toBeDisabled();
  await expect(today).toBeFocused();
});

test("keeps the full date and touch targets in view at phone and wall densities", async ({
  page,
}) => {
  for (const [caseName, width, height, target] of [
    ["day", 320, 640, "44px"],
    ["wall", 1366, 768, "56px"],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(`${exampleURL}${caseName}?bare`);
    const isDay = caseName === "day";
    await expect(
      page.getByRole("heading", {
        name: isDay ? "Friday, December 11, 2026" : "December 7–13, 2026",
      }),
    ).toBeInViewport({ ratio: 1 });

    const period = isDay ? "day" : "week";

    for (const name of [`Previous ${period}`, `Next ${period}`, "Today"]) {
      const button = page.getByRole("button", { name });
      await expect(button).toBeInViewport({ ratio: 1 });
      await expect(button).toHaveCSS("min-width", target);
      await expect(button).toHaveCSS("min-height", target);
    }

    if (isDay) {
      await page.getByRole("button", { name: "Previous day" }).tap();
      await expect(
        page.getByRole("heading", { name: "Thursday, December 10, 2026" }),
      ).toBeVisible();
    }
  }
});

test("mirrors inherited RTL controls while keeping their localized names and meaning", async ({
  page,
}) => {
  await page.goto(`${exampleURL}rtl?bare`);
  const previous = page.getByRole("button", { name: "الأسبوع السابق" });
  const next = page.getByRole("button", { name: "الأسبوع التالي" });
  const today = page.getByRole("button", { name: "اليوم" });

  await expect(previous.locator("svg")).toHaveCSS("transform", "matrix(-1, 0, 0, 1, 0, 0)");
  await expect(next.locator("svg")).toHaveCSS("transform", "matrix(-1, 0, 0, 1, 0, 0)");
  const previousX = await previous.evaluate((element) => element.getBoundingClientRect().x);
  const nextX = await next.evaluate((element) => element.getBoundingClientRect().x);
  const todayX = await today.evaluate((element) => element.getBoundingClientRect().x);
  expect(previousX).toBeGreaterThan(nextX);
  expect(nextX).toBeGreaterThan(todayX);

  await next.click();
  await expect(page.getByRole("heading", { name: "١٤–٢٠ ديسمبر ٢٠٢٦" })).toBeVisible();
  await today.click();
  await expect(page.getByRole("heading", { name: "٧–١٣ ديسمبر ٢٠٢٦" })).toBeVisible();
});
