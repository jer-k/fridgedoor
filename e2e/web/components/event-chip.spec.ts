import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test("truncates a long title while the host button keeps its full name and keyboard action", async ({
  page,
}) => {
  await page.setViewportSize({ width: 280, height: 640 });
  await page.goto(`${workbenchURL}EventChipExample/long-title?bare`);

  const fullTitle = "Community garden volunteer orientation and greenhouse tour";

  const button = page.getByRole("button", {
    name: `${fullTitle}, 9:15 AM, Saturday, June 6`,
    exact: true,
  });

  const title = button.getByText(fullTitle, { exact: true });
  await expect(title).toBeVisible();
  await expect(title).toHaveCSS("text-overflow", "ellipsis");
  expect(await title.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await expect(button.getByText("9:15 AM", { exact: true })).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(1);

  await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Event opened", { exact: true })).toBeVisible();
});

test("leaves an overflow row passive and inherits the Orchard wall text size", async ({ page }) => {
  await page.goto(`${workbenchURL}EventChipExample/all-day?bare`);

  const entry = page.getByRole("listitem").filter({ hasText: "School holiday" });
  const title = entry.getByText("School holiday", { exact: true });
  await expect(title).toHaveCSS("font-size", "16px");
  await expect(entry).toHaveText("School holiday");
  await expect(page.getByRole("button")).toHaveCount(0);

  await page.locator("html").evaluate((root) => {
    root.dataset.density = "wall";
  });
  await expect(title).toHaveCSS("font-size", "22px");
});
