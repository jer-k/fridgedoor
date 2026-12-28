import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

for (const [layout, opener] of [
  ["dialog", "Edit chore"],
  ["sheet", "Chore details"],
] as const) {
  test(`keeps the list and its keys inside a ${layout} on a small phone`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`${workbenchURL}SelectExample/${layout}?bare`);
    const trigger = page.getByRole("button", { name: opener });
    const dialog = page.getByRole("dialog");
    const box = page.getByRole("combobox", { name: "Repeat" });
    const list = page.getByRole("listbox", { name: "Repeat" });
    const picked = page.getByRole("option", { name: "Every week" });

    await trigger.click();
    await box.click();
    await expect(picked).toBeFocused();
    await expect(list).toBeInViewport({ ratio: 1 });

    for (const option of await page.getByRole("option").all()) {
      await option.click({ trial: true });
    }

    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(box).toBeFocused();

    const panel = await dialog.boundingBox();

    await box.click();
    await expect(picked).toBeFocused();
    await page.mouse.click((panel?.x ?? 0) + 8, (panel?.y ?? 0) + (panel?.height ?? 0) - 8);
    await expect(list).toBeHidden();
    await expect(dialog).toBeVisible();

    await box.click();
    await expect(picked).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(box).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}
