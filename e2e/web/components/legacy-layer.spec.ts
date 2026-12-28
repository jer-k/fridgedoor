import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test("an older style rule loses to a library utility", async ({ page }) => {
  await page.goto(`${workbenchURL}ButtonExample/primary?bare`);

  const button = page.getByRole("button", { name: "Save" });
  await expect(button).toBeVisible();

  const color = await button.evaluate((element) => getComputedStyle(element).color);

  await page.addStyleTag({
    content: "@layer legacy { button { color: rgb(1, 2, 3); letter-spacing: 7px; } }",
  });

  await expect(button).toHaveCSS("letter-spacing", "7px");
  await expect(button).toHaveCSS("color", color);
});
