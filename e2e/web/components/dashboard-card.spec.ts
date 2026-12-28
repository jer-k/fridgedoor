import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

const exampleURL = `${workbenchURL}DashboardCardExample/`;

test("keeps the heading and action within the card on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`${exampleURL}long-title?bare`);

  const name = "Plans for the neighborhood library fundraiser";
  const card = page.getByRole("region", { name });
  const heading = card.getByRole("heading", { name, level: 2 });
  const action = card.getByRole("button", { name: "More plans" });

  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(action).toBeInViewport({ ratio: 1 });
  await expect(action).toHaveCSS("min-height", "44px");
  await expect(action).toHaveCSS("min-width", "44px");
  expect(
    await card.evaluate(
      (element) =>
        element.scrollWidth <= element.clientWidth &&
        document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);

  await action.tap();
  await expect(card.getByText("Pack tomorrow’s lunch")).toBeVisible();
});

test("supports wall density and native keyboard activation", async ({ page }) => {
  await page.goto(`${exampleURL}wall?bare`);

  const card = page.getByRole("region", { name: "Later today" });
  const action = card.getByRole("button", { name: "More plans" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(card).toHaveCSS("font-size", "22px");
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(card).toHaveCSS("font-size", "28px");
  await expect(action).toHaveCSS("min-height", "56px");
  await expect(action).toHaveCSS("min-width", "56px");

  await page.keyboard.press("Tab");
  await expect(action).toBeFocused();
  await page.keyboard.press("Enter");
  const collapse = card.getByRole("button", { name: "Fewer plans", expanded: true });
  await expect(collapse).toBeFocused();
  await expect(card.getByText("Pack tomorrow’s lunch")).toBeVisible();

  await page.keyboard.press("Space");
  await expect(action).toBeFocused();
  await expect(card.getByText("Pack tomorrow’s lunch")).toBeHidden();
});
