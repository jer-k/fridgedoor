import { expect, test } from "../../../support/browser-test.ts";
import { workbenchURL } from "../../../../playwright.config.ts";

test("wraps a long heading before the action and keeps the control usable on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`${workbenchURL}SectionExample/weekend?bare`);

  const heading = page.getByRole("heading", { name: "Chores for the long weekend", level: 2 });
  const metadata = page.getByText("Ready for the next school day");
  const action = page.getByRole("button", { name: "Completed chores" });
  await expect(heading).toBeVisible();
  await expect(metadata).toBeVisible();
  await expect(action).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const metadataBox = await metadata.boundingBox();
  const actionBox = await action.boundingBox();

  if (metadataBox === null || actionBox === null) throw new Error("The header is not laid out");
  expect(actionBox.y).toBeGreaterThanOrEqual(metadataBox.y + metadataBox.height);
  expect(actionBox.width).toBeGreaterThanOrEqual(44);
  expect(actionBox.height).toBeGreaterThanOrEqual(44);

  await page.keyboard.press("Tab");
  await expect(action).toBeFocused();
  await expect(action).toHaveCSS("outline-style", "solid");
  await action.tap();
  await expect(action).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("listitem").filter({ hasText: "Water the herbs" })).toBeVisible();
});

test("puts the trailing action on the left in a right-to-left section", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto(`${workbenchURL}SectionExample/rtl?bare`);

  const heading = page.getByRole("heading", { name: "مهام اليوم", level: 2 });
  const action = page.getByRole("button", { name: "المهام المكتملة" });
  await expect(heading).toHaveCSS("text-align", "start");
  await expect(action).toBeVisible();
  const headingBox = await heading.boundingBox();
  const actionBox = await action.boundingBox();

  if (headingBox === null || actionBox === null) throw new Error("The header is not laid out");
  expect(actionBox.x + actionBox.width).toBeLessThan(headingBox.x);
  expect(actionBox.y).toBeLessThan(headingBox.y + headingBox.height);
});

test("increases heading size and touch targets on wall displays", async ({ page }) => {
  const heading = page.getByRole("heading", { name: "Chores", level: 2 });
  const action = page.getByRole("button", { name: "Completed chores" });

  const headingSize = () =>
    heading.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));

  await page.goto(`${workbenchURL}SectionExample/chores?bare`);
  const standardSize = await headingSize();
  await page.locator("html").evaluate((root) => root.setAttribute("data-density", "wall"));
  await expect(action).toBeVisible();
  expect(await headingSize()).toBeGreaterThan(standardSize);
  expect((await action.boundingBox())?.height).toBeGreaterThanOrEqual(56);
});
