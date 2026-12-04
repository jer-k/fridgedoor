import { expect, test } from "@playwright/test";

test("loads the app and reports a healthy database", async ({ page }) => {
  const database = process.env["TEST_DATABASE_URL"] === undefined ? "sqlite" : "pg";

  await page.goto("/");
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "fridgedoor", exact: true })).toBeVisible();
  await expect(page.getByText(`Connected · ${database}`, { exact: true })).toBeVisible();
});
