import { expect, test, type Locator } from "../../support/browser-test.ts";
import { tapSize } from "../../support/tap-size.ts";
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
  },
  {
    width: 320,
    height: 568,
    colorScheme: "dark",
    fontSize: "22px",
    wall: false,
  },
  {
    width: 320,
    height: 568,
    colorScheme: "dark",
    fontSize: "200%",
    wall: false,
  },
  {
    width: 390,
    height: 844,
    colorScheme: "light",
    fontSize: "16px",
    wall: false,
  },
  {
    width: 412,
    height: 915,
    colorScheme: "dark",
    fontSize: "16px",
    wall: true,
  },
  {
    width: 1179,
    height: 820,
    colorScheme: "light",
    fontSize: "16px",
    wall: false,
  },
  {
    width: 1920,
    height: 1080,
    colorScheme: "dark",
    fontSize: "16px",
    wall: true,
  },
] as const;

for (const { width, height, colorScheme, fontSize, wall } of scenarios) {
  test(`aligns ${width}px ${wall ? "wall " : ""}task cards at ${fontSize} text`, async ({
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
    const target = wall ? 56 : 44;

    for (const { name, action, detail } of rows) {
      const toggle = page.getByRole("checkbox", { name: action, exact: true });
      const row = page.getByRole("listitem").filter({ has: toggle });
      const title = row.getByRole("button", { name, exact: true });
      const actions = row.getByRole("button", { name: `Actions for ${name} for Ada`, exact: true });
      await actions.scrollIntoViewIfNeeded();

      const [titleBox, check, menu] = await Promise.all([box(title), box(toggle), box(actions)]);

      expect(check.x + check.width + 4).toBeLessThanOrEqual(titleBox.x);
      expect(Math.min(menu.width, menu.height)).toBeGreaterThanOrEqual(target);

      const lines = await title.evaluate((element) => {
        const node = element.querySelector('[data-part="task-title-text"]')?.lastChild;

        if (node == null) throw new Error("Expected the title text");

        const text = document.createRange();
        text.selectNodeContents(node);

        return Array.from(text.getClientRects(), ({ x, y, width, height }) => ({
          x,
          y,
          width,
          height,
        }));
      });

      const [first] = lines;

      if (first === undefined) throw new Error("Expected a rendered task title");

      const firstLine = await title.evaluate((element) => {
        const text = element.querySelector('[data-part="task-title-text"]') ?? element;

        return text.getBoundingClientRect().y + parseFloat(getComputedStyle(text).lineHeight) / 2;
      });

      const boxMiddle = await toggle.evaluate((element) => {
        const { y, height } = element.getBoundingClientRect();

        return y + height / 2;
      });

      expect(Math.abs(firstLine - boxMiddle)).toBeLessThan(5);

      for (const line of lines) {
        const under =
          line.y + line.height <= menu.y + menu.height / 3 ||
          line.y >= menu.y + (2 * menu.height) / 3;

        expect(under || line.x + line.width <= menu.x + 1).toBe(true);
      }

      if (detail !== null) await expect(row.getByText(detail, { exact: true })).toBeVisible();

      if (name === "Unload the dishwasher" && fontSize !== "200%") {
        const dishwasherLines = await title.evaluate((element) => {
          const text = element.querySelector('[data-part="task-title-text"]')?.lastChild;

          if (text == null) throw new Error("Expected the title text");

          const start = (text.textContent ?? "").indexOf("dishwasher");
          const word = document.createRange();

          word.setStart(text, start);
          word.setEnd(text, start + "dishwasher".length);

          return word.getClientRects().length;
        });

        expect(dishwasherLines).toBe(1);
      }

      if (name === longTitle && fontSize === "200%") expect(titleBox.width).toBeGreaterThan(80);

      expect(await tapSize(toggle)).toBeGreaterThanOrEqual(target);
      toggleLefts.push(check.x);
    }

    expect(Math.max(...toggleLefts) - Math.min(...toggleLefts)).toBeLessThan(1);

    if (fontSize === "200%") {
      const heading = page.getByRole("heading", { name: "Rosemary Featherstonehaugh" });
      const dot = await box(heading.locator('[data-part="task-member-dot"]'));

      const top = await heading.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element.lastChild!);

        return range.getClientRects()[0]!.top;
      });

      expect(top).toBeLessThan(dot.y + dot.height);
    }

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
  { width: 1179, height: 820, wall: false },
]) {
  test(`keeps each assignee beside their box beneath the title at ${width}px (${wall ? "wall" : "standard"})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const fixture = wall ? "compact-cards-wall" : "compact-cards";
    await page.goto(`${workbenchURL}TaskBoardExample/${fixture}?bare`);

    if (wall) await page.addStyleTag({ content: "html { font-size: 24px; }" });

    await page.getByRole("button", { name: /^Board view:/ }).click();
    await page.getByRole("menuitemradio", { name: "By time of day" }).click();

    const task = "Pack the cooler and refill everyone's water bottles for the picnic";
    const ada = page.getByRole("checkbox", { name: `Mark ${task} done for Ada`, exact: true });
    const row = page.getByRole("listitem").filter({ has: ada });
    const title = row.getByRole("button", { name: task, exact: true });
    const max = row.getByRole("checkbox", { name: `Mark ${task} done for Max`, exact: true });
    const adaName = row.getByText("Ada", { exact: true });
    const maxName = row.getByText("Max", { exact: true });
    const menu = row.getByRole("button", { name: `Actions for ${task} for Ada`, exact: true });

    await expect(title).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await row.scrollIntoViewIfNeeded();

    const [card, heading, clock, icon, firstCheck, secondCheck, adaLabel, maxLabel, actions] =
      await Promise.all([
        box(row),
        box(row.locator('[data-part="task-title-text"]')),
        box(row.getByText(/10:45/)),
        box(row.locator('[data-part="task-icon"]')),
        box(ada),
        box(max),
        box(adaName),
        box(maxName),
        box(menu),
      ]);

    if (wall) expect(heading.height).toBeGreaterThan(64);

    expect(heading.y + heading.height).toBeLessThanOrEqual(clock.y + 1);
    expect(icon.x + icon.width).toBeLessThanOrEqual(card.x + card.width);
    expect(clock.x + clock.width).toBeLessThanOrEqual(card.x + card.width);
    expect(clock.y + clock.height).toBeLessThan(firstCheck.y);
    expect(firstCheck.x).toBeCloseTo(secondCheck.x);
    expect(firstCheck.y + firstCheck.height).toBeLessThan(secondCheck.y);

    for (const [label, check] of [
      [adaLabel, firstCheck],
      [maxLabel, secondCheck],
    ] as const) {
      expect(label.x).toBeGreaterThanOrEqual(check.x + check.width + 4);
      expect(label.y + label.height / 2).toBeCloseTo(check.y + check.height / 2, 0);
    }

    expect(actions.x).toBeGreaterThanOrEqual(adaLabel.x + adaLabel.width);
    expect(await tapSize(ada)).toBeGreaterThanOrEqual(wall ? 56 : 44);

    await ada.press("Tab");
    await expect(menu).toBeFocused();
    await menu.press("Tab");
    await expect(max).toBeFocused();
    await max.click();
    await expect(row.getByRole("checkbox", { name: `Undo ${task} for Max` })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(ada).toHaveAttribute("aria-checked", "false");
  });
}
