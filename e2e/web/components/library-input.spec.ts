import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test("a box that turns read-only during a save keeps focus and caret, then takes typing again", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}InputExample/saving?bare`);

  const box = page.getByRole("textbox", { name: "Dinner name" });

  const surface = await box.evaluate((node) => getComputedStyle(node).backgroundColor);

  await box.click();
  await box.press("End");
  await box.press("ArrowLeft");
  await box.press("ArrowLeft");
  await box.press("Enter");
  await expect(box).not.toBeEditable();
  await expect(box).toBeEnabled();
  await expect(box).not.toHaveCSS("background-color", surface);
  await page.keyboard.type("zz");
  await page.keyboard.press("Delete");
  await expect(box).toHaveValue("Sheet-pan chicken");
  await expect(box).toBeFocused();
  await expect(box).toHaveJSProperty("selectionStart", "Sheet-pan chick".length);

  await box.press("Enter");
  await expect(box).toBeEditable();
  await expect(box).toHaveCSS("background-color", surface);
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

test("clearing a search by keyboard returns focus for the next query", async ({ page }) => {
  await page.goto(`${workbenchURL}InputExample/search?bare`);

  const search = page.getByRole("searchbox", { name: "Search recipes" });
  const clear = page.getByRole("button", { name: "Clear search" });

  await search.fill("Tacos");
  await search.press("Tab");
  await expect(clear).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(clear).toHaveCount(0);
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await page.keyboard.type("Pasta");
  await expect(search).toHaveValue("Pasta");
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
