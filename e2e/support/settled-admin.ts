import { expect, type Page } from "@playwright/test";

/** Wait for the Members card and its initial roster before using the other Admin controls. */
export async function settledAdmin(page: Page) {
  const members = page.getByRole("region", { name: "Members", exact: true });
  await expect(members.getByRole("button", { name: "Add member" })).toBeVisible();
  await expect(members.getByText("Loading members…")).toHaveCount(0);
}
