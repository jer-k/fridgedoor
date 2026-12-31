import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

const exampleURL = `${workbenchURL}DateNavigatorExample/`;

test("keeps focus on boundary arrows and skips the disabled Today button", async ({ page }) => {
  await page.setViewportSize({ width: 460, height: 780 });
  await page.goto(`${exampleURL}week?bare`);
  const heading = page.getByRole("heading", { name: "December 7–13, 2026" });
  const previous = page.getByRole("button", { name: "Previous week" });
  const next = page.getByRole("button", { name: "Next week" });
  const today = page.getByRole("button", { name: "Today" });

  await expect(heading).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const position = await previous.boundingBox();

  await previous.focus();
  await page.keyboard.press("Enter");
  const first = page.getByRole("heading", { name: "November 30–December 6, 2026" });
  await expect(first).toBeVisible();
  await expect(previous).toBeFocused();
  expect(await previous.boundingBox()).toEqual(position);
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

  await page.keyboard.press("Tab");
  await expect(today).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading).toBeVisible();
  await expect(today).toHaveJSProperty("disabled", true);
  await expect(today).not.toBeFocused();
  await next.focus();
  await page.keyboard.press("Tab");
  await expect(today).not.toBeFocused();
});

test("keeps the full date and touch targets in view at phone and wall densities", async ({
  page,
}) => {
  for (const [caseName, width, height, target] of [
    ["day", 320, 640, 44],
    ["wall", 1366, 768, 56],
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
      await expect
        .poll(async () => {
          const box = await button.boundingBox();

          return Math.min(box?.width ?? 0, box?.height ?? 0);
        })
        .toBeGreaterThanOrEqual(target);
    }

    if (!isDay) await page.setViewportSize({ width: 680, height });

    const previous = page.getByRole("button", { name: `Previous ${period}` });

    await page.evaluate(() => document.fonts.ready);
    const position = await previous.boundingBox();

    await previous.tap();
    await expect(
      page.getByRole("heading", {
        name: isDay ? "Thursday, December 10, 2026" : "November 30–December 6, 2026",
      }),
    ).toBeInViewport({ ratio: 1 });
    expect(await previous.boundingBox()).toEqual(position);
  }
});

test("orders inherited RTL controls while keeping their localized names and meaning", async ({
  page,
}) => {
  await page.goto(`${exampleURL}rtl?bare`);
  const previous = page.getByRole("button", { name: "الأسبوع السابق" });
  const next = page.getByRole("button", { name: "الأسبوع التالي" });
  const today = page.getByRole("button", { name: "اليوم" });

  const previousX = await previous.evaluate((element) => element.getBoundingClientRect().x);
  const nextX = await next.evaluate((element) => element.getBoundingClientRect().x);
  const todayX = await today.evaluate((element) => element.getBoundingClientRect().x);
  expect(previousX).toBeGreaterThan(nextX);
  expect(nextX).toBeGreaterThan(todayX);

  const tipOffset = (button: typeof next) =>
    button.locator("svg path").evaluate((path: SVGPathElement) => {
      const matrix = path.getScreenCTM();

      if (!matrix) throw new Error("Chevron is not on screen");

      const start = path.getPointAtLength(0).matrixTransform(matrix);
      const tip = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(matrix);

      return tip.x - start.x;
    });

  expect(await tipOffset(previous)).toBeGreaterThan(0);
  expect(await tipOffset(next)).toBeLessThan(0);
  await next.click();
  await expect(page.getByRole("heading", { name: "١٤–٢٠ ديسمبر ٢٠٢٦" })).toBeVisible();
  await today.click();
  await expect(page.getByRole("heading", { name: "٧–١٣ ديسمبر ٢٠٢٦" })).toBeVisible();
});
