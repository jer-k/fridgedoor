import { expect, test } from "@playwright/test";

test("the static workbench lists cases and opens a case by its URL", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));

  await page.goto("/__workbench/");
  await expect(page.getByRole("heading", { name: "Workbench" })).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Workbench" })).toBeVisible();
  await expect(page.getByRole("link", { name: "App/connected-sqlite" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "CarouselExample/photo", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "PagerExample/rtl", exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "LightboxExample/gallery", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "AgendaExample/all-day-only" }).click();

  await expect(page).toHaveURL(/\/__workbench\/AgendaExample\/all-day-only$/);
  await expect(page.locator("[data-workbench-ready]")).toBeVisible();
  await expect(page.getByRole("region", { name: "Agenda" })).toBeVisible();
  await expect(page.getByTitle("Effect UI inspector")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the static workbench hides the inspector for a bare case URL", async ({ page }) => {
  await page.goto("/__workbench/PagerExample/rtl?bare");

  await expect(page.locator("[data-workbench-ready]")).toBeVisible();
  await expect(page.getByTitle("Effect UI inspector")).toHaveCount(0);
});
