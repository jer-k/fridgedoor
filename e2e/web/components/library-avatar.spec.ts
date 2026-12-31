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

test("keeps wide initials centered as text grows on phones and wall displays", async ({ page }) => {
  await page.goto(`${exampleURL}broken-image?bare`);
  const avatar = page.getByRole("img", { name: "Mina Walker" });
  const initials = avatar.getByText("MW", { exact: true });
  await expect(initials).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const expectRoomForInitials = async () => {
    const circle = (await avatar.boundingBox())!;
    const letters = (await initials.boundingBox())!;
    const left = letters.x - circle.x;
    const right = circle.x + circle.width - letters.x - letters.width;

    expect(circle.height).toBeCloseTo(circle.width, 1);
    expect(left).toBeGreaterThan(1);
    expect(right).toBeCloseTo(left, 0);
  };

  const size = async () => (await avatar.boundingBox())?.width ?? 0;
  const [normal, wide] = wallText;

  await setText(page, "standard", normal);
  expect(await size()).toBe(44);

  await setText(page, "standard", normal, "200%");
  await expectRoomForInitials();

  await setText(page, "wall", normal);
  expect(await size()).toBe(56);
  expect((await contrast(avatar)).ratio).toBeGreaterThanOrEqual(4.5);

  await setText(page, "wall", normal, "200%");
  await expectRoomForInitials();

  await setText(page, "wall", wide);
  expect(await size()).toBeCloseTo(71.3, 0);
  await expectRoomForInitials();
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
