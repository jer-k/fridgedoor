import { expect, test } from "@playwright/test";

test("loads the app and reports a healthy database @pg", async ({ page }) => {
  const database = process.env["TEST_DATABASE_URL"] === undefined ? "sqlite" : "pg";

  await page.goto("/?view=by-person");
  await expect(page).toHaveURL(/\/tasks\?view=by-person$/);
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await expect(navigation.getByRole("link", { name: "Tasks" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await navigation.getByRole("link", { name: "Settings" }).tap();
  await expect(page.getByRole("heading", { name: "About" })).toBeVisible();
  await expect(page.getByText(`Connected · ${database}`, { exact: true })).toBeVisible();
});
