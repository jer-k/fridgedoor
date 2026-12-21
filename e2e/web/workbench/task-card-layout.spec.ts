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
    width: 412,
    height: 915,
    colorScheme: "dark",
    fontSize: "16px",
    wall: true,
    utilities: "stacked",
  },
  {
    width: 430,
    height: 932,
    colorScheme: "dark",
    fontSize: "16px",
    wall: true,
    utilities: "stacked",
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

for (const { width, height, wall } of [
  { width: 320, height: 568, wall: true },
  { width: 320, height: 568, wall: false },
  { width: 390, height: 844, wall: false },
  { width: 1179, height: 820, wall: false },
]) {
  test(`keeps each assignee beside their toggle beneath the title at ${width}px (${wall ? "wall" : "standard"})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const fixture = wall ? "compact-cards-wall" : "compact-cards";
    await page.goto(`${workbenchURL}TaskBoardExample/${fixture}?bare`);

    if (wall) await page.addStyleTag({ content: "html { font-size: 24px; }" });

    await page.getByRole("button", { name: /^Board view:/ }).click();
    await page.getByRole("menuitemradio", { name: "By time of day" }).click();

    const task = "Pack the cooler and refill everyone's water bottles for the picnic";
    const ada = page.getByRole("button", { name: `Mark ${task} done for Ada`, exact: true });
    const row = page.getByRole("listitem").filter({ has: ada });
    const title = row.getByRole("button", { name: task, exact: true });
    const max = row.getByRole("button", { name: `Mark ${task} done for Max`, exact: true });
    const adaChip = row.getByText("Ada", { exact: true });
    const maxChip = row.getByText("Max", { exact: true });
    const menu = row.getByRole("button", { name: `Actions for ${task} for Ada`, exact: true });
    const grip = row.getByRole("button", { name: `Reorder ${task}`, exact: true });

    await expect(title).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    const [card, heading, clock, icon, firstCheck, secondCheck, adaLabel, maxLabel] =
      await Promise.all([
        box(row),
        box(title),
        box(row.getByText(/10:45/)),
        box(row.locator('[data-part="task-icon"]')),
        box(ada),
        box(max),
        box(adaChip),
        box(maxChip),
      ]);

    if (wall) expect(heading.height).toBeGreaterThan(64);

    expect(heading.y + heading.height).toBeLessThanOrEqual(clock.y);
    expect(icon.x + icon.width).toBeLessThanOrEqual(clock.x);
    expect(clock.x + clock.width).toBeLessThanOrEqual(card.x + card.width);
    expect(Math.max(clock.y + clock.height, icon.y + icon.height)).toBeLessThan(firstCheck.y);
    expect(firstCheck.x).toBeCloseTo(secondCheck.x);
    expect(firstCheck.y + firstCheck.height).toBeLessThan(secondCheck.y);

    for (const [label, check] of [
      [adaLabel, firstCheck],
      [maxLabel, secondCheck],
    ] as const) {
      const gap = check.x - (label.x + label.width);

      expect(gap).toBeGreaterThanOrEqual(4);
      expect(gap).toBeLessThanOrEqual(12);
      expect(label.y + label.height / 2).toBeCloseTo(check.y + check.height / 2, 0);
    }

    const [actions, handle] = await Promise.all([box(menu), box(grip)]);
    expect(actions.x + actions.width <= handle.x || actions.y + actions.height <= handle.y).toBe(
      true,
    );
    expect(Math.max(actions.y + actions.height, handle.y + handle.height)).toBeLessThanOrEqual(
      secondCheck.y,
    );

    await ada.press("Tab");
    await expect(menu).toBeFocused();
    await menu.press("Tab");
    await expect(grip).toBeFocused();
    await grip.press("Tab");
    await expect(max).toBeFocused();
    await max.click();
    await expect(row.getByRole("button", { name: `Undo ${task} for Max` })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(ada).toHaveAttribute("aria-pressed", "false");
  });
}
