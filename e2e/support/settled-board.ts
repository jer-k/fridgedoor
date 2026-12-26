import { expect, type Page } from "@playwright/test";

/**
 * Wait until the task board has saved. Its boxes keep their look during a save and ignore taps, so
 * an enabled box doesn't show that the save is over.
 */
export async function settledBoard(page: Page) {
  await expect(page.locator("[data-task-board]")).toBeVisible();
  await expect(page.locator("[data-task-board][aria-busy=true]")).toHaveCount(0);
}
