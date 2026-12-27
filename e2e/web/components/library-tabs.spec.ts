import { expect, test, type Locator } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const textLeft = (element: Locator) =>
  element.evaluate((node) => {
    const range = node.ownerDocument.createRange();

    range.selectNodeContents(node);

    return range.getBoundingClientRect().left;
  });

for (const { width, height, density } of [
  { width: 320, height: 700, density: "standard" },
  { width: 390, height: 844, density: "standard" },
  { width: 1280, height: 800, density: "wall" },
]) {
  test(`lines up tab text with card text at ${width}px, ${density}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`${workbenchURL}TabsExample/card?bare`);
    await page.evaluate((value) => {
      document.documentElement.dataset.density = value;
    }, density);
    const tab = page.getByRole("tab", { name: "Board" });
    const line = page.getByText("Board for this household");

    await expect(line).toBeVisible();
    await expect
      .poll(async () => Math.abs((await textLeft(tab)) - (await textLeft(line))))
      .toBeLessThan(0.5);
  });
}
