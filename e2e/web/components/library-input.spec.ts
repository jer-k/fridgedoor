import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test("a box that turns read-only during a save keeps focus and caret, then takes typing again", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}InputExample/saving?bare`);

  const box = page.getByRole("textbox", { name: "Dinner name" });

  await box.click();
  await box.press("End");
  await box.press("ArrowLeft");
  await box.press("ArrowLeft");
  await box.press("Enter");
  await expect(box).not.toBeEditable();
  await expect(box).toBeEnabled();
  await page.keyboard.type("zz");
  await page.keyboard.press("Backspace");
  await expect(box).toHaveValue("Sheet-pan chicken");
  await expect(box).toBeFocused();
  await expect(box).toHaveJSProperty("selectionStart", "Sheet-pan chick".length);

  await box.press("Enter");
  await expect(box).toBeEditable();
  await page.keyboard.type("!");
  await expect(box).toHaveValue("Sheet-pan chick!en");
});

test("a read-only box can be reached by Tab and its text selected", async ({ page }) => {
  await page.goto(`${workbenchURL}InputExample/readOnly?bare`);

  const box = page.getByRole("textbox", { name: "Recipe link" });

  await expect(box).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(box).toBeFocused();
  await expect(box).not.toBeEditable();
  await box.press("ControlOrMeta+a");

  const selected = await box.evaluate((node: HTMLInputElement) =>
    node.value.slice(node.selectionStart ?? 0, node.selectionEnd ?? 0),
  );

  expect(selected).toBe("https://example.com/tacos");
});

test("an amount stays left to right on a right-to-left page", async ({ page }) => {
  await page.goto(`${workbenchURL}InputExample/negative?bare`);

  const box = page.getByRole("textbox", { name: "Balance change" });

  await expect(box).toBeVisible();
  await page.evaluate(() => (document.documentElement.dir = "rtl"));

  await expect(box).toHaveCSS("direction", "ltr");
  await expect(box).toHaveAttribute("inputmode", "decimal");
  await expect(box).toHaveValue("-12.50");
});

test("the whole-number keypad preserves the draft for the page to validate", async ({ page }) => {
  await page.goto(`${workbenchURL}InputExample/numeric?bare`);

  const box = page.getByRole("textbox", { name: "Portions" });

  await expect(box).toHaveAttribute("inputmode", "numeric");
  await expect(box).toHaveAttribute("type", "text");
  await box.fill("004");
  await expect(box).toHaveValue("004");
  await box.press("End");
  await box.press("Backspace");
  await expect(box).toHaveValue("00");
  await box.fill("4.5");
  await expect(box).toHaveValue("4.5");
  await box.clear();
  await expect(box).toHaveValue("");
});
