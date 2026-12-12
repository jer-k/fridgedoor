import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../playwright.config.ts";

test("a resize hides trailing controls, updates the count and keeps keyboard focus in the group", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}OverflowGroupExample/wide?bare`);
  const group = page.getByRole("group", { name: "Hike packing list" });
  const water = group.getByRole("button", { name: "Water" });
  const trailMap = group.getByRole("button", { name: "Trail map" });
  const status = group.getByRole("status");
  await expect(group.getByRole("button")).toHaveCount(4);
  await expect(status).toBeEmpty();

  await water.focus();
  await page.keyboard.press("Tab");
  await expect(trailMap).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(trailMap).toHaveAttribute("aria-pressed", "true");

  await group.evaluate((element) => element.style.setProperty("inline-size", "236px"));
  await expect(status).toHaveText("3 more items");
  await expect(group.getByText("+3", { exact: true })).toBeVisible();
  await expect(group.getByRole("button")).toHaveCount(1);
  await expect(group).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(water).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Clear selection" })).toBeFocused();

  await group.evaluate((element) => element.style.removeProperty("inline-size"));
  await expect(status).toBeEmpty();
  await expect(group.getByRole("button")).toHaveCount(4);
  await expect(trailMap).toHaveAttribute("aria-pressed", "true");
});

test("intrinsic size changes can reveal a hidden item without resizing the row", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}OverflowGroupExample/narrow?bare`);
  const group = page.getByRole("group", { name: "Hike packing list" });
  const status = group.getByRole("status");
  const trailMap = group.getByText("Trail map", { exact: true });
  await expect(status).toHaveText("2 more items");

  await trailMap.evaluate((element) => element.style.setProperty("inline-size", "134px"));
  await expect(status).toHaveText("3 more items");
  await expect(trailMap).toBeHidden();

  await trailMap.evaluate((element) => element.style.setProperty("inline-size", "110px"));
  await expect(status).toHaveText("2 more items");
  await expect(trailMap).toBeVisible();
});
