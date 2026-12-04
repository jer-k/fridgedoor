import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test("keeps the task board within a phone viewport and responds to touch", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${workbenchURL}TaskBoardExample/portrait-phone?bare`);

  await expect(page.getByRole("heading", { name: "Up for Grabs" })).toBeAttached();
  await expect(page.getByRole("tab", { name: "By person" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const toggle = page.getByRole("button", { name: "Mark Brush teeth done for Ada" });
  const size = await toggle.boundingBox();
  expect(size?.width).toBeGreaterThanOrEqual(44);
  expect(size?.height).toBeGreaterThanOrEqual(44);

  await toggle.tap();
  await expect(page.getByRole("button", { name: "Undo Brush teeth for Ada" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("tab", { name: "By time of day" }).tap();
  await expect(page.getByRole("heading", { name: "Morning" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark Brush teeth done for Max" })).toBeVisible();
});

test("gives wall boards larger targets and shows late and missed states", async ({ page }) => {
  await page.goto(`${workbenchURL}TaskBoardExample/wall?bare`);

  const toggle = page.getByRole("button", { name: "Mark Brush teeth done for Ada" });
  await expect(toggle).toBeVisible();

  const size = await toggle.boundingBox();
  expect(size?.width).toBeGreaterThanOrEqual(64);
  expect(size?.height).toBeGreaterThanOrEqual(64);

  await page.goto(`${workbenchURL}TaskBoardExample/late-and-missed?bare`);

  await expect(
    page.getByRole("listitem").filter({ hasText: "Laundry" }).getByText("Late"),
  ).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: "Stretch" }).getByText("Missed"),
  ).toBeVisible();
});
