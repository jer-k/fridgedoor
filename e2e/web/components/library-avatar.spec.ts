import { expect, test, type Page } from "../../support/browser-test.ts";
import { contrast } from "../../support/contrast.ts";
import { workbenchURL } from "../../../playwright.config.ts";

const exampleURL = `${workbenchURL}AvatarExample/`;

const wallText = [
  { body: "1.375rem", caption: "1.125rem" },
  { body: "1.75rem", caption: "1.4375rem" },
] as const;

const setText = (page: Page, density: string, text: (typeof wallText)[number], root = "100%") =>
  page.evaluate(
    ({ density, text, root }) => {
      const { dataset, style } = document.documentElement;

      dataset["density"] = density;
      style.fontSize = root;

      if (density === "standard") return;

      style.setProperty("--fd-ui-text-body", text.body);
      style.setProperty("--fd-ui-text-caption", text.caption);
    },
    { density, text, root },
  );

test("grows a medium avatar with its initials on a wide wall screen only", async ({ page }) => {
  await page.goto(`${exampleURL}medium?bare`);
  const avatar = page.getByRole("img", { name: "Kit Alvarez" });
  const size = async () => (await avatar.boundingBox())?.width ?? 0;
  const [normal, wide] = wallText;

  await setText(page, "standard", normal);
  expect(await size()).toBe(44);

  await setText(page, "standard", normal, "200%");
  expect(await size()).toBe(44);

  await setText(page, "wall", normal);
  expect(await size()).toBe(56);
  expect((await contrast(avatar)).ratio).toBeGreaterThanOrEqual(4.5);

  await setText(page, "wall", normal, "200%");
  expect(await size()).toBe(56);

  await setText(page, "wall", wide);
  expect(await size()).toBeCloseTo(71.3, 0);
  await expect(avatar).toHaveCSS("height", await avatar.evaluate((n) => getComputedStyle(n).width));
});

test("keeps the initials readable in both colour schemes", async ({ page }) => {
  for (const [colorScheme, caseName] of [
    ["light", "deep-color"],
    ["dark", "pale-color"],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(`${exampleURL}${caseName}?bare`);
    const avatar = page.getByRole("img", { name: "Kit Alvarez" });

    await expect(avatar).toBeInViewport();
    const { ratio, lightInk } = await contrast(avatar);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(lightInk).toBe(colorScheme === "dark");
  }
});

test("a root theme selection overrides the system and restores it when cleared", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${exampleURL}medium?bare`);
  const avatar = page.getByRole("img", { name: "Kit Alvarez" });
  await expect(avatar).toBeInViewport();
  expect((await contrast(avatar)).lightInk).toBe(false);

  await page.locator("html").evaluate((root) => root.setAttribute("data-theme", "dark"));
  await expect(avatar).toHaveCSS("color-scheme", "dark");
  expect((await contrast(avatar)).lightInk).toBe(true);

  await page.locator("html").evaluate((root) => root.removeAttribute("data-theme"));
  expect((await contrast(avatar)).lightInk).toBe(false);
});
