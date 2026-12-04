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
    page.getByRole("link", { name: "TaskBoardExample/wall", exact: true }),
  ).toBeVisible();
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

test("a static demo deep link bundles the photos and fonts", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));

  await page.goto("/__workbench/LightboxDemo/album-ambient?bare");
  await page.getByRole("button", { name: "Mountain reflections" }).click();

  const dialog = page.getByRole("dialog", { name: "Photo viewer" });
  const photo = dialog.getByRole("img", { name: "Mountains reflected in a turquoise lake" });

  await expect(photo).toHaveJSProperty("naturalHeight", 2400);
  await expect(dialog).toHaveCSS("font-family", "Figtree, system-ui, sans-serif");
  expect(
    await page.evaluate(async () => (await document.fonts.load("700 1em Figtree")).length),
  ).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
