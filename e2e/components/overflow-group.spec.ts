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

test("intrinsic size changes reflow a scaled row without changing its layout width", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}OverflowGroupExample/narrow?bare`);
  const group = page.getByRole("group", { name: "Hike packing list" });
  const status = group.getByRole("status");
  const trailMap = group.getByText("Trail map", { exact: true });
  await expect(status).toHaveText("2 more items");
  await group.evaluate((element) => element.style.setProperty("transform", "scale(0.5)"));

  await trailMap.evaluate((element) => element.style.setProperty("inline-size", "134px"));
  await expect(status).toHaveText("3 more items");
  await expect(trailMap).toBeHidden();

  await trailMap.evaluate((element) => element.style.setProperty("inline-size", "110px"));
  await expect(status).toHaveText("2 more items");
  await expect(trailMap).toBeVisible();
});

test("the count-only row leaves every choice reachable through the disclosure", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}OverflowGroupExample/counter?bare`);
  const group = page.getByRole("group", { name: "Hike packing list" });
  await expect(group.getByRole("status")).toHaveText("4 more items");
  await expect(group.getByText("+4", { exact: true })).toBeVisible();
  await expect(group.getByRole("button")).toHaveCount(0);

  const disclosure = page.getByText("All packing items", { exact: true });
  expect(
    await disclosure.evaluate((element) => element.getBoundingClientRect().height),
  ).toBeGreaterThanOrEqual(44);
  await disclosure.press("Enter");
  const firstAid = page.getByRole("button", { name: "First aid" });
  await firstAid.press("Enter");
  await expect(firstAid).toHaveAttribute("aria-pressed", "true");
});

test("an empty row has no count or choices", async ({ page }) => {
  await page.goto(`${workbenchURL}OverflowGroupExample/empty?bare`);
  const group = page.getByRole("group", { name: "Hike packing list" });
  await expect(group.getByRole("status")).toBeEmpty();
  await expect(group.getByRole("button")).toHaveCount(0);
  await expect(page.getByText("All packing items", { exact: true })).toHaveCount(0);
});
