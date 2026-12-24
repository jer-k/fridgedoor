import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const tapHighlight = "-webkit-tap-highlight-color";

const clear = "rgba(0, 0, 0, 0)";

for (const id of ["setting", "ticked", "disabled"]) {
  test(`shows no tap highlight around a checkbox, ${id}`, async ({ page }) => {
    await page.goto(`${workbenchURL}CheckboxExample/${id}?bare`);
    const control = page.getByRole("checkbox");
    const labels = page.locator("label");

    await expect(control).toHaveCSS(tapHighlight, clear);
    await expect(labels).toHaveCount(2);
    await expect(labels.first()).toHaveCSS(tapHighlight, clear);
    await expect(labels.last()).toHaveCSS(tapHighlight, clear);
  });
}

test("shows no tap highlight around the choices of a checkbox group", async ({ page }) => {
  await page.goto(`${workbenchURL}CheckboxExample/weekdays?bare`);
  const choices = page.locator("label").filter({ has: page.getByRole("checkbox") });

  await expect(choices).toHaveCount(7);

  for (const choice of await choices.all()) await expect(choice).toHaveCSS(tapHighlight, clear);
});
