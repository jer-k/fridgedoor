import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test("grows wall body text with the screen, and leaves standard text alone", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${workbenchURL}ButtonExample/primary?bare`);

  const button = page.getByRole("button", { name: "Save" }).first();
  const html = page.locator("html");

  await expect(button).toHaveCSS("font-size", "16px");
  await html.evaluate((root) => {
    root.dataset.density = "wall";
  });
  await expect(button).toHaveCSS("font-size", "22px");

  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(button).toHaveCSS("font-size", "28px");

  await html.evaluate((root) => {
    root.dataset.density = "standard";
  });
  await expect(button).toHaveCSS("font-size", "16px");
});
