import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const tapHighlight = "-webkit-tap-highlight-color";

const clear = "rgba(0, 0, 0, 0)";

for (const id of ["off", "disabledOff", "labelHidden"]) {
  test(`shows no tap highlight around a switch, ${id}`, async ({ page }) => {
    await page.goto(`${workbenchURL}SwitchExample/${id}?bare`);
    const control = page.getByRole("switch", { name: "Remind me" });

    await expect(control).toHaveCSS(tapHighlight, clear);
    await expect(page.locator("label").filter({ has: control })).toHaveCSS(tapHighlight, clear);

    if (id !== "labelHidden") {
      await expect(page.locator("label").filter({ hasText: "Remind me" })).toHaveCSS(
        tapHighlight,
        clear,
      );
    }
  });
}
