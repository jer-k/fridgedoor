import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test("a closing dialog keeps its height, and nothing in it can be used", async ({ page }) => {
  await page.goto(`${workbenchURL}DialogExample/emptying?bare`);
  await page.addStyleTag({
    content: "[role=dialog][data-ending-style] { transition-duration: 4000ms !important; }",
  });
  await page.getByRole("button", { name: "Delete list" }).click();

  const dialog = page.getByRole("dialog");

  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(dialog).not.toHaveAttribute("data-starting-style");
  await dialog.evaluate((node) =>
    Promise.all(node.getAnimations().map((animation) => animation.finished)),
  );

  const height = await dialog.evaluate((node: HTMLElement) => node.offsetHeight);
  const remove = dialog.getByRole("button", { name: "Delete" });
  const box = await remove.boundingBox();

  await remove.click();

  const leaving = page.locator("[role=dialog][data-ending-style]");

  await expect(leaving).toContainText("Delete Groceries");
  expect(await leaving.evaluate((node: HTMLElement) => node.offsetHeight)).toBe(height);
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);

  const focused = await leaving.evaluate((node) => {
    node.querySelector("input")?.focus();

    return node.contains(document.activeElement);
  });

  expect(focused).toBe(false);
  await expect(leaving).toHaveCount(1);
  await expect(page.getByText("Saved: 1,")).toBeVisible();
});
