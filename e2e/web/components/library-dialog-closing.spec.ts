import { expect, test, type Page } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

/**
 * Opens a dialog whose content empties in the same step as it closes, and
 * slows its way out so that it can be tried while it lasts.
 */
const open = async (page: Page) => {
  await page.goto(`${workbenchURL}DialogExample/emptying?bare`);
  await page.addStyleTag({
    content: ":root { --transition-duration-dialog-exit: 4000ms !important; }",
  });
  await page.getByRole("button", { name: "Delete list" }).click();

  const dialog = page.getByRole("dialog");

  await dialog.getByRole("textbox", { name: "Reason" }).fill("We moved");
  await dialog.evaluate((node) =>
    Promise.all(node.getAnimations().map((animation) => animation.finished)),
  );

  return dialog;
};

const closing = "[role=dialog][data-ending-style]";

test("a closing dialog keeps what it showed", async ({ page }) => {
  const dialog = await open(page);
  const height = await dialog.evaluate((node: HTMLElement) => node.offsetHeight);
  const field = await dialog.getByRole("textbox").elementHandle();

  await dialog.getByRole("button", { name: "Delete" }).click();

  const leaving = page.locator(closing);

  await expect(leaving).toContainText("Delete Groceries");
  await expect(leaving).toContainText("Its items go too.");
  await expect(leaving.locator("input")).toHaveValue("We moved");
  await expect(leaving.locator("button", { hasText: "Cancel" })).toHaveCount(1);
  expect(await leaving.evaluate((node: HTMLElement) => node.offsetHeight)).toBe(height);
  expect(await field?.evaluate((node) => node.isConnected)).toBe(true);
});

test("nothing in a closing dialog can be used", async ({ page }) => {
  const dialog = await open(page);
  const remove = dialog.getByRole("button", { name: "Delete" });
  const box = await remove.boundingBox();

  await remove.click();
  await expect(page.locator(closing)).toHaveCount(1);
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.keyboard.press("Escape");

  const focused = await page.locator(closing).evaluate((node) => {
    node.querySelector("input")?.focus();

    return node.contains(document.activeElement);
  });

  expect(focused).toBe(false);
  await expect(page.locator(closing)).toHaveCount(1);
  await expect(page.getByText("Saved: 1,")).toBeVisible();
});

test("reopening a closing dialog shows the new content", async ({ page }) => {
  const dialog = await open(page);

  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(closing)).toHaveCount(1);
  await page.getByRole("button", { name: "Delete list" }).click();
  await expect(page.locator(closing)).toHaveCount(0);
  await expect(dialog).toHaveCount(1);
  await expect(dialog.getByRole("textbox", { name: "Reason" })).toHaveValue("");
});
