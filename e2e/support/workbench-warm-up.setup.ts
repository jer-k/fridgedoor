import { expect, test } from "./browser-test.ts";
import { workbenchURL } from "../../playwright.config.ts";

test("opens a workbench case", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(`${workbenchURL}DashboardCardExample/long-title?bare`);
  await expect(page.getByRole("button", { name: "More plans" })).toBeVisible({ timeout: 45_000 });
});
