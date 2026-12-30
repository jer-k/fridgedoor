import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

const tapHighlight = "-webkit-tap-highlight-color";

const clear = "rgba(0, 0, 0, 0)";

for (const id of ["off", "labelHidden"]) {
  test(`shows no tap highlight around a switch, ${id}`, async ({ page }) => {
    await page.goto(`${workbenchURL}SwitchExample/${id}?bare`);
    const control = page.getByRole("switch", { name: "Remind me" });

    await expect(control).toHaveCSS(tapHighlight, clear);
    await expect(page.locator("label").filter({ has: control })).toHaveCSS(tapHighlight, clear);

    if (id !== "labelHidden") {
      const label = page.getByText("Remind me", { exact: true });
      const slider = control.locator("span:has(> span)");

      await expect(label).toHaveCSS(tapHighlight, clear);
      await page.setViewportSize({ width: 320, height: 700 });
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      await expect(control).toHaveCSS("width", "48px");
      await expect(control).toHaveCSS("height", "28px");
      await expect(slider).toHaveCSS("width", "22px");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(slider).toHaveCSS("transition-duration", "0s");
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await expect(slider).toHaveCSS("transition-duration", "0.12s");
      await label.tap();
      await expect(control).toBeChecked();
      await expect(slider).toHaveCSS("translate", "20px");
      await control.press("Space");
      await expect(control).not.toBeChecked();
      await expect(slider).toHaveCSS("transition-duration", "0s");
      await expect(slider).toHaveCSS("translate", "0px");
    }
  });
}
