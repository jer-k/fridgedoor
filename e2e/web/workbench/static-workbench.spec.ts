import { expect, test } from "@playwright/test";

test("the static workbench lists cases and opens a case by its URL", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));

  await page.goto("/__workbench/");
  await expect(page.getByRole("heading", { name: "Workbench" })).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Workbench" })).toBeVisible();
  await expect(page.getByRole("link", { name: "App/page-not-found" })).toBeVisible();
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
  await page.getByRole("link", { name: "AgendaExample/all-day-only", exact: true }).click();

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

test("a static demo deep link bundles the photos and default theme", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));

  await page.goto("/__workbench/LightboxDemo/album?bare");
  await page.getByRole("button", { name: "Mountain reflections" }).click();

  const dialog = page.getByRole("dialog", { name: "Photo viewer" });
  const photo = dialog.getByRole("img", { name: "Mountains reflected in a turquoise lake" });

  await expect(photo).toHaveJSProperty("naturalHeight", 2400);
  await expect(dialog).toHaveCSS("font-family", "system-ui, sans-serif");
  expect(errors).toEqual([]);
});

test("the built Orchard palette follows the system and explicit themes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/__workbench/MemberAvatarExample/standalone?bare");
  const avatar = page.getByRole("img", { name: "Celia Vale" });
  await expect(avatar).toBeVisible();
  const light = await avatar.evaluate((element) => getComputedStyle(element).color);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(avatar).not.toHaveCSS("color", light);
  const dark = await avatar.evaluate((element) => getComputedStyle(element).color);

  await page.locator("html").evaluate((root) => root.setAttribute("data-theme", "light"));
  await expect(avatar).toHaveCSS("color", light);
  await avatar.evaluate((element) => element.parentElement?.setAttribute("data-theme", "dark"));
  await expect(avatar).toHaveCSS("color", dark);
});

test("the built Orchard card uses the bundled display and body fonts", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/__workbench/UpNextCardExample/upcoming?bare");
  const card = page.getByRole("article");
  const title = card.getByRole("heading", { name: "Morning at the garden" });

  await expect(title).toBeVisible();
  await expect(title).toHaveCSS("font-family", /^"?Fraunces"?/);
  await expect(card).toHaveCSS("font-family", /^"?Figtree"?/);
  await expect(card).toHaveCSS("background-color", "rgb(255, 254, 250)");

  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;

    return [...document.fonts].flatMap((face) => (face.status === "loaded" ? [face.family] : []));
  });

  expect(loaded).toEqual(expect.arrayContaining(["Fraunces", "Figtree"]));

  for (const font of ["figtree", "fraunces"]) {
    const license = await page.request.get(`/licenses/${font}-ofl.txt`);

    await expect(license).toBeOK();
    expect(await license.text()).toContain("SIL Open Font License, Version 1.1");
  }
});
