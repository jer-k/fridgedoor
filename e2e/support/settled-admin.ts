import { expect, type Page } from "@playwright/test";

/**
 * Wait until household administration has its members. Their card grows as they arrive, which moves
 * the cards below it and can carry a button away from a press that has already begun.
 */
export async function settledAdmin(page: Page) {
  const members = page.getByRole("region", { name: "Household", exact: true });
  await expect(members.getByRole("button", { name: "Add member" })).toBeVisible();
  await expect(members.getByText("Loading members…")).toHaveCount(0);
}
