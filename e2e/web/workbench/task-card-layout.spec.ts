import { expect, test, type Locator } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const longTitle = "Take the recycling bins to the end of the driveway";

const box = async (locator: Locator) => {
  await expect(locator).toBeVisible();
  const bounds = await locator.boundingBox();

  if (bounds === null) throw new Error("Expected a rendered task control");

  return bounds;
};

const scenarios = [
  { width: 320, height: 568, colorScheme: "dark", scale: 200, wall: false },
  { width: 390, height: 844, colorScheme: "light", scale: 100, wall: false },
  { width: 1179, height: 820, colorScheme: "light", scale: 100, wall: false },
  { width: 1920, height: 1080, colorScheme: "dark", scale: 100, wall: true },
] as const;

for (const { width, height, colorScheme, scale, wall } of scenarios) {
  test(`aligns the completion column in ${width}px task cards`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    const fixture = wall ? "compact-cards-wall" : "compact-cards";
    await page.goto(`${workbenchURL}TaskBoardExample/${fixture}?bare`);

    if (scale !== 100) await page.addStyleTag({ content: `html { font-size: ${scale}%; }` });

    const rows = [
      { name: longTitle, action: `Mark ${longTitle} done for Ada`, detail: "Late" },
      { name: "Brush teeth", action: "Mark Brush teeth done for Ada", detail: null },
      { name: "Set the table", action: "Undo Set the table for Ada", detail: "Done by Max" },
    ];

    const toggleLefts = [];

    for (const { name, action, detail } of rows) {
      const toggle = page.getByRole("button", { name: action, exact: true });
      const row = page.getByRole("listitem").filter({ has: toggle });
      const title = row.getByRole("button", { name, exact: true });

      const [titleBox, check, menu, grip] = await Promise.all([
        box(title),
        box(toggle),
        box(row.getByRole("button", { name: `Actions for ${name} for Ada`, exact: true })),
        box(row.getByRole("button", { name: `Reorder ${name}`, exact: true })),
      ]);

      expect(titleBox.y).toBeCloseTo(check.y);
      expect(titleBox.x + titleBox.width + 4).toBeLessThanOrEqual(check.x);
      expect(check.x + check.width + 4).toBeLessThanOrEqual(menu.x);
      expect(menu.x).toBeCloseTo(grip.x);
      expect(menu.y + menu.height + 4).toBeLessThanOrEqual(grip.y);
      expect(Math.min(check.width, check.height)).toBeGreaterThanOrEqual(wall ? 64 : 45);
      expect(Math.min(menu.width, menu.height, grip.width, grip.height)).toBeGreaterThanOrEqual(
        wall ? 56 : 44,
      );

      const firstLineCenter = await title.evaluate((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);
        const line = text.getClientRects()[0];

        if (line === undefined) throw new Error("Expected a rendered task title");

        return line.y + line.height / 2;
      });

      expect(Math.abs(firstLineCenter - (check.y + check.height / 2))).toBeLessThan(5);

      if (detail !== null) await expect(row.getByText(detail, { exact: true })).toBeVisible();

      toggleLefts.push(check.x);
    }

    expect(Math.max(...toggleLefts) - Math.min(...toggleLefts)).toBeLessThan(1);
  });
}

test("keeps each member slot in the same completion column", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`${workbenchURL}TaskBoardExample/compact-cards?bare`);
  await page.getByRole("tab", { name: "By time of day" }).click();

  const ada = page.getByRole("button", { name: "Mark Brush teeth done for Ada" });
  const row = page.getByRole("listitem").filter({ has: ada });
  const max = row.getByRole("button", { name: "Mark Brush teeth done for Max" });
  const title = row.getByRole("button", { name: "Brush teeth", exact: true });

  const [adaBox, maxBox, titleBox] = await Promise.all([box(ada), box(max), box(title)]);

  expect(adaBox.x).toBeCloseTo(maxBox.x);
  expect(adaBox.y).toBeCloseTo(titleBox.y);
  expect(adaBox.y + adaBox.height).toBeLessThan(maxBox.y);
  await expect(row.getByText("Ada", { exact: true })).toBeVisible();
  await expect(row.getByText("Max", { exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });

  const [menu, grip] = await Promise.all([
    box(row.getByRole("button", { name: "Actions for Brush teeth for Ada" })),
    box(row.getByRole("button", { name: "Reorder Brush teeth" })),
  ]);

  expect(menu.y).toBeCloseTo(grip.y);
  expect(grip.x - (menu.x + menu.width)).toBeGreaterThanOrEqual(4);
});
