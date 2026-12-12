import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const exampleURL = `${workbenchURL}EventCardExample/`;

test("wraps plain-text details on a narrow right-to-left display", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`${exampleURL}rtl?bare`);

  const card = page.getByRole("article");
  await expect(card).toHaveCSS("direction", "rtl");
  await expect(card.getByRole("heading", { name: "زيارة المكتبة مع العائلة" })).toBeVisible();
  await expect(card.getByText("مكتبة الحي", { exact: true })).toBeVisible();
  await expect(card.getByText("نور حداد", { exact: true })).toBeVisible();
  await expect(card.getByText("نح", { exact: true })).toHaveAttribute("aria-hidden", "true");
  await expect(card.getByText("https://example.invalid/events/", { exact: false })).toHaveCSS(
    "white-space",
    "pre-wrap",
  );
  await expect(card.getByRole("link")).toHaveCount(0);
  expect(
    await card.evaluate(
      (element) =>
        element.scrollWidth <= element.clientWidth &&
        document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test("uses wall typography and displays imported markup literally", async ({ page }) => {
  await page.goto(`${exampleURL}wall?bare`);

  const card = page.getByRole("article");
  await expect(card).toHaveCSS("font-size", "22px");
  await expect(card.getByRole("heading", { name: "Library volunteer night" })).toBeVisible();
  await expect(card.getByText('<img src="https://example.invalid/notice.png">')).toBeVisible();
  await expect(card.getByRole("img", { includeHidden: true })).toHaveCount(0);
});
