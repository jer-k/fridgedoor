import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

import { contrast } from "../../support/contrast.ts";

const exampleURL = `${workbenchURL}MemberAvatarExample/`;

test("keeps the initials readable in both colour schemes", async ({ page }) => {
  for (const [colorScheme, caseName] of [
    ["light", "deep-colour"],
    ["dark", "pale-colour"],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(`${exampleURL}${caseName}?bare`);
    const avatar = page.getByRole("img", { name: "Celia Vale" });

    await expect(avatar).toBeInViewport();
    const { ratio, lightInk } = await contrast(avatar);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(lightInk).toBe(colorScheme === "dark");
  }

  await page.goto(`${exampleURL}wall?bare`);
  const wall = page.getByRole("img", { name: "李明" });
  await expect(wall).toHaveCSS("width", "56px");
  expect((await contrast(wall)).ratio).toBeGreaterThanOrEqual(4.5);
});

test("a root theme selection overrides the system and restores it when cleared", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${exampleURL}standalone?bare`);
  const avatar = page.getByRole("img", { name: "Celia Vale" });
  await expect(avatar).toBeInViewport();
  await expect(avatar).toHaveCSS("width", "44px");
  expect((await contrast(avatar)).lightInk).toBe(false);

  await page.locator("html").evaluate((root) => root.setAttribute("data-theme", "dark"));
  await expect(avatar).toHaveCSS("color-scheme", "dark");
  expect((await contrast(avatar)).lightInk).toBe(true);

  await page.locator("html").evaluate((root) => root.removeAttribute("data-theme"));
  expect((await contrast(avatar)).lightInk).toBe(false);
});
