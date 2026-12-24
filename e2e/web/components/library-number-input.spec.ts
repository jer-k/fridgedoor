import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test("stepper buttons are named for their field, and Tab passes them by", async ({ page }) => {
  await page.goto(`${workbenchURL}NumberInputExample/pair?bare`);

  await expect(page.locator("body")).toMatchAriaSnapshot(`
    - text: Minutes
    - button "Decrease Minutes"
    - textbox "Minutes": "1440"
    - button "Increase Minutes" [disabled]
    - text: Seconds
    - button "Decrease Seconds"
    - textbox "Seconds"
    - button "Increase Seconds"
  `);

  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: "Minutes" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: "Seconds" })).toBeFocused();

  await page.getByRole("button", { name: "Increase Seconds" }).click();
  await expect(page.getByRole("textbox", { name: "Seconds" })).toHaveValue("0");
  await expect(page.getByRole("textbox", { name: "Minutes" })).toHaveValue("1440");
});
