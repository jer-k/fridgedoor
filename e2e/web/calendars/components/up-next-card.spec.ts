import { expect, test, type Locator } from "../../../support/browser-test.ts";
import { workbenchURL } from "../../../../playwright.config.ts";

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
