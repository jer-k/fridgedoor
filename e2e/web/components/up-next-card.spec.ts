import { expect, test, type Locator } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const fontSize = (locator: Locator) =>
  locator.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));

async function expectNoOverflow(card: Locator) {
  expect(
    await card.evaluate((element) => ({
      cardFits: element.scrollWidth <= element.clientWidth,
      pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    })),
  ).toEqual({ cardFits: true, pageFits: true });
}

test("shows the selected appointment before and after it starts", async ({ page }) => {
  const card = page.getByRole("article");
  const title = card.getByRole("heading", { name: "Morning at the garden" });

  await page.goto(`${workbenchURL}UpNextCardExample/upcoming?bare`);
  await expect(title).toBeVisible();
  await expect(card.getByText("Up next", { exact: true })).toBeVisible();
  await expect(card.getByText("In 18 min", { exact: true })).toBeVisible();
  await expect(card.getByText("West entrance, Cedar Grove")).toBeVisible();
  const owner = card.getByText("Robin Chen", { exact: true });
  const avatar = owner.locator("..").getByText("RC", { exact: true });
  await expect(owner).toBeVisible();
  await expect(avatar).toBeVisible();
  await expect(avatar).toHaveAttribute("aria-hidden", "true");
  await expect(card.getByText(/Owned by/)).toHaveCount(0);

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
  const bodyTime = card.getByText(/^9:30\s+AM$/u);

  const title = card.getByRole("heading", {
    name: "NeighborhoodSeedLibraryWorkshopAndAutumnPlantExchange Planning Session",
  });

  const html = page.locator("html");

  await html.evaluate((element) => {
    element.dataset.density = "standard";
  });
  await expect(title).toBeInViewport();
  await expectNoOverflow(card);

  const phoneTitleSize = await fontSize(title);

  await page.setViewportSize({ width: 1920, height: 1080 });

  const standardTitleSize = await fontSize(title);
  const standardBodySize = await fontSize(bodyTime);

  await html.evaluate((element) => {
    element.dataset.density = "wall";
  });
  await expect(title).toBeInViewport();

  const wallTitleSize = await fontSize(title);
  const wallBodySize = await fontSize(bodyTime);

  expect(wallTitleSize).toBeGreaterThan(phoneTitleSize);
  expect(wallTitleSize).toBeGreaterThan(standardTitleSize);
  expect(wallBodySize).toBeGreaterThan(standardBodySize);

  await card.evaluate((element) => {
    element.parentElement?.style.setProperty("max-inline-size", "20rem");
  });
  await expect(title).toBeInViewport();
  await expectNoOverflow(card);

  expect(await fontSize(title)).toBeLessThan(wallTitleSize);
  expect(await fontSize(bodyTime)).toBe(wallBodySize);
});
