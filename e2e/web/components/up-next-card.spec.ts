import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test("shows the selected appointment before and after it starts", async ({ page }) => {
  const card = page.getByRole("article");
  const title = card.getByRole("heading", { name: "Morning at the garden" });

  await page.goto(`${workbenchURL}UpNextCardExample/upcoming?bare`);
  await expect(title).toBeVisible();
  await expect(card.getByText("Up next", { exact: true })).toBeVisible();
  await expect(card.getByText("In 18 min", { exact: true })).toBeVisible();
  await expect(card.getByText("West entrance, Cedar Grove")).toBeVisible();
  await expect(card.getByText("Owned by Robin Chen")).toBeVisible();

  await page.goto(`${workbenchURL}UpNextCardExample/ongoing?bare`);
  await expect(title).toBeVisible();
  await expect(card.getByText("Happening now")).toBeVisible();
  await expect(card.getByText(/Until 10:15\s+AM/u)).toBeVisible();
  await expect(card.getByRole("status")).toHaveCount(0);
});

test("fits a long title on the narrow phone and scales it up on the wall", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`${workbenchURL}UpNextCardExample/long-title?bare`);

  const card = page.getByRole("article");

  const title = card.getByRole("heading", {
    name: "NeighborhoodSeedLibraryWorkshopAndAutumnPlantExchange Planning Session",
  });

  await expect(title).toBeInViewport();

  const phoneFontSize = await title.evaluate((element) =>
    parseFloat(getComputedStyle(element).fontSize),
  );

  expect(
    await card.evaluate((element) => ({
      cardFits: element.scrollWidth <= element.clientWidth,
      pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    })),
  ).toEqual({ cardFits: true, pageFits: true });

  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(title).toBeInViewport();

  const wallFontSize = await title.evaluate((element) =>
    parseFloat(getComputedStyle(element).fontSize),
  );

  expect(wallFontSize).toBeGreaterThan(phoneFontSize);
});
