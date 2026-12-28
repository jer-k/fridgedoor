import { expect, test, type Page } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

/** The wall's text at 1280px wide and at 1920px. */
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
  await page.goto(`${workbenchURL}AvatarExample/medium?bare`);
  const avatar = page.getByRole("img", { name: "Kit Alvarez" });
  const size = async () => (await avatar.boundingBox())?.width ?? 0;
  const [normal, wide] = wallText;

  await setText(page, "standard", normal);
  expect(await size()).toBe(44);

  await setText(page, "standard", normal, "200%");
  expect(await size()).toBe(44);

  await setText(page, "wall", normal);
  expect(await size()).toBe(56);

  await setText(page, "wall", normal, "200%");
  expect(await size()).toBe(56);

  await setText(page, "wall", wide);
  expect(await size()).toBeCloseTo(71.3, 0);
  await expect(avatar).toHaveCSS("height", await avatar.evaluate((n) => getComputedStyle(n).width));
});
