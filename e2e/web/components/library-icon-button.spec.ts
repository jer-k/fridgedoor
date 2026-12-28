import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";
import { settledSheet } from "../../support/settled-sheet.ts";

const sizes = [
  { size: "a phone", viewport: { width: 390, height: 844 }, density: "standard", way: "Done" },
  { size: "a wall", viewport: { width: 1920, height: 1080 }, density: "wall", way: "Escape" },
];

const open = async (page: Page, density: string) => {
  await page.goto(`${workbenchURL}LibraryIconButtonExample/lockable?bare`);
  const trigger = page.getByRole("button", { name: "List options" });

  await expect(trigger).toBeVisible();
  await page.locator("html").evaluate((root, value) => (root.dataset.density = value), density);

  return { trigger, dialog: page.getByRole("dialog", { name: "Grocery list options" }) };
};

/** Every way a person presses a trigger. `force` presses one marked disabled. */
const pressDisabled = async (page: Page, name: string) => {
  const trigger = page.getByRole("button", { name });

  await trigger.click({ force: true });
  await trigger.tap({ force: true });
  await trigger.focus();

  for (const key of ["Enter", "Space", "ArrowDown", "ArrowUp"]) await page.keyboard.press(key);

  await expect(trigger).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("menu")).toHaveCount(0);
};

for (const { size, viewport, density, way } of sizes) {
  test.describe(`a kit trigger on ${size}`, () => {
    test.use({ hasTouch: true, viewport });

    test("keeps focus when it turns off, opens nothing, then opens again", async ({ page }) => {
      const { trigger, dialog } = await open(page, density);

      await page.keyboard.press("Tab");
      await expect(trigger).toBeFocused();
      await page.keyboard.press("F2");

      await expect(trigger).toHaveAttribute("aria-disabled", "true");
      await expect(trigger).not.toHaveAttribute("disabled");
      await expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
      await expect(trigger).toBeFocused();
      await expect(trigger).toHaveCSS("opacity", "1");
      await expect(trigger).toHaveCSS("outline-style", "solid");
      await expect(trigger.locator("span")).toHaveCSS("opacity", "0.5");
      expect((await new AxeBuilder({ page }).include(".fd-showcase").analyze()).violations).toEqual(
        [],
      );
      await pressDisabled(page, "List options");

      await page.keyboard.press("F2");
      await expect(trigger).not.toHaveAttribute("aria-disabled");
      await expect(trigger).toBeFocused();
      await page.keyboard.press("Enter");
      await settledSheet(dialog);
      await dialog.getByRole("button", { name: "Done" }).click();
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();

      await trigger.tap();
      await expect(dialog).toBeVisible();
    });

    if (density === "standard")
      test("opens no menu from a turned off menu trigger", async ({ page }) => {
        const { trigger } = await open(page, density);
        const menuTrigger = page.getByRole("button", { name: "List actions" });

        await trigger.focus();
        await page.keyboard.press("F2");
        await expect(menuTrigger).toHaveAttribute("aria-disabled", "true");
        await expect(menuTrigger).toHaveAttribute("aria-haspopup", "menu");
        await pressDisabled(page, "List actions");

        await trigger.focus();
        await page.keyboard.press("F2");
        await expect(menuTrigger).not.toHaveAttribute("aria-disabled");
        await menuTrigger.focus();
        await page.keyboard.press("ArrowDown");
        await expect(page.getByRole("menu")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(menuTrigger).toBeFocused();
      });

    test(`takes focus back after it turned off behind its dialog, closed by ${way}`, async ({
      page,
    }) => {
      const { trigger, dialog } = await open(page, density);

      await trigger.tap();
      await settledSheet(dialog);
      await dialog.getByRole("button", { name: "Turn off list options" }).click();

      if (way === "Done") await dialog.getByRole("button", { name: "Done" }).click();
      else await page.keyboard.press("Escape");

      await expect(dialog).toBeHidden();
      await expect(trigger).toHaveAttribute("aria-disabled", "true");
      await expect(trigger).toBeFocused();
      await pressDisabled(page, "List options");
    });
  });
}
