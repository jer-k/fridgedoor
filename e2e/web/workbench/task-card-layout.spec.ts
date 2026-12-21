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
  {
    width: 320,
    height: 568,
    colorScheme: "light",
    fontSize: "16px",
    wall: false,
    utilities: "below",
  },
  {
    width: 320,
    height: 568,
    colorScheme: "dark",
    fontSize: "22px",
    wall: false,
    utilities: "below",
  },
  {
    width: 320,
    height: 568,
    colorScheme: "dark",
    fontSize: "200%",
    wall: false,
    utilities: "below",
  },
  {
    width: 390,
    height: 844,
    colorScheme: "light",
    fontSize: "16px",
    wall: false,
    utilities: "inline",
  },
  {
    width: 1179,
    height: 820,
    colorScheme: "light",
    fontSize: "16px",
    wall: false,
    utilities: "stacked",
  },
  {
    width: 1600,
    height: 900,
    colorScheme: "dark",
    fontSize: "16px",
    wall: true,
    utilities: "below",
  },
  {
    width: 1920,
    height: 1080,
    colorScheme: "dark",
    fontSize: "16px",
    wall: true,
    utilities: "below",
  },
] as const;

for (const { width, height, colorScheme, fontSize, wall, utilities } of scenarios) {
  test(`aligns ${width}px task cards at ${fontSize} text with ${utilities} utilities`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    const fixture = wall ? "compact-cards-wall" : "compact-cards";
    await page.goto(`${workbenchURL}TaskBoardExample/${fixture}?bare`);

    await page.addStyleTag({ content: `html { font-size: ${fontSize}; }` });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    const rows = [
      { name: longTitle, action: `Mark ${longTitle} done for Ada`, detail: "Late" },
      { name: "Brush teeth", action: "Mark Brush teeth done for Ada", detail: null },
      { name: "Set the table", action: "Undo Set the table for Ada", detail: "Done by Max" },
      {
        name: "Unload the dishwasher",
        action: "Undo Unload the dishwasher for Ada",
        detail: "Done by Max",
      },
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

      if (utilities === "stacked") {
        expect(check.x + check.width + 4).toBeLessThanOrEqual(menu.x);
        expect(menu.x).toBeCloseTo(grip.x);
        expect(menu.y + menu.height + 4).toBeLessThanOrEqual(grip.y);
      } else {
        expect(menu.y).toBeCloseTo(grip.y);
        expect(menu.x + menu.width + 4).toBeLessThanOrEqual(grip.x);

        if (utilities === "below") expect(menu.y).toBeGreaterThanOrEqual(check.y + check.height);
        else expect(menu.y + menu.height / 2).toBeCloseTo(check.y + check.height / 2);
      }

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

      if (name === "Unload the dishwasher" && fontSize !== "200%") {
        const dishwasherLines = await title.evaluate((element) => {
          const text = element.firstChild;

          if (text === null) throw new Error("Expected the title text");

          const start = (text.textContent ?? "").indexOf("dishwasher");
          const word = document.createRange();

          word.setStart(text, start);
          word.setEnd(text, start + "dishwasher".length);

          return word.getClientRects().length;
        });

        expect(dishwasherLines).toBe(1);
      }

      if (name === longTitle && fontSize === "200%") expect(titleBox.width).toBeGreaterThan(90);

      toggleLefts.push(check.x);
    }

    expect(Math.max(...toggleLefts) - Math.min(...toggleLefts)).toBeLessThan(1);

    if (width === 390) {
      const laneList = page.locator('[data-part="task-sections"]');

      const secondLane = laneList.locator('[data-part="task-section"]').filter({
        has: page.getByRole("heading", { name: "Max", exact: true }),
      });

      const [list, lane] = await Promise.all([box(laneList), box(secondLane)]);
      const peek = list.x + list.width - lane.x;

      expect(peek).toBeGreaterThanOrEqual(20);
      expect(peek).toBeLessThanOrEqual(32);
    }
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
  const adaChip = row.getByText("Ada", { exact: true });
  const maxChip = row.getByText("Max", { exact: true });
  const menu = row.getByRole("button", { name: "Actions for Brush teeth for Ada" });
  const grip = row.getByRole("button", { name: "Reorder Brush teeth" });

  for (const width of [320, 1179]) {
    await page.setViewportSize({ width, height: 820 });

    const [adaLabel, maxLabel, firstCheck, secondCheck] = await Promise.all([
      box(adaChip),
      box(maxChip),
      box(ada),
      box(max),
    ]);

    const firstGap = firstCheck.x - (adaLabel.x + adaLabel.width);
    const secondGap = secondCheck.x - (maxLabel.x + maxLabel.width);

    expect(Math.abs(firstGap - secondGap)).toBeLessThan(1);
    expect(firstGap).toBeGreaterThanOrEqual(4);
    expect(firstGap).toBeLessThanOrEqual(12);
    expect(Math.abs(adaLabel.y - (firstCheck.y + firstCheck.height))).toBeLessThan(10);
    expect(await adaChip.evaluate((label) => getComputedStyle(label).fontSize)).toBe("14px");
  }

  await ada.press("Tab");
  await expect(menu).toBeFocused();
  await menu.press("Tab");
  await expect(grip).toBeFocused();
  await grip.press("Tab");
  await expect(max).toBeFocused();
});
