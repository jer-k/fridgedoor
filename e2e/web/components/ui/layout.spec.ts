import { expect, test } from "../../../support/browser-test.ts";
import type { Page } from "@playwright/test";
import { workbenchURL } from "../../../../playwright.config.ts";

type Setting = {
  readonly name: string;
  readonly width: number;
  readonly wall?: boolean;
  readonly large?: boolean;
};

const settings: ReadonlyArray<Setting> = [
  { name: "320px", width: 320 },
  { name: "320px, 200% text", width: 320, large: true },
  { name: "wall density, 200% text at 390px", width: 390, wall: true, large: true },
];

async function open(page: Page, path: string, setting: Omit<Setting, "name">) {
  await page.setViewportSize({ width: setting.width, height: 900 });
  await page.goto(`${workbenchURL}${path}?bare`);
  await expect(page.locator(".fd-piece, h2, h6, h3, [role=status]").first()).toBeAttached({
    timeout: 20_000,
  });
  await page.evaluate(
    ({ wall, large }) => {
      if (wall === true) document.documentElement.dataset["density"] = "wall";

      if (large === true) document.documentElement.style.fontSize = "200%";

      return document.fonts.ready;
    },
    { wall: setting.wall, large: setting.large },
  );
}

const overflow = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;

    return Math.max(
      0,
      ...[...document.querySelectorAll(".fd-piece-example *")].flatMap((node) => {
        const box = node.getBoundingClientRect();

        if (box.width <= 1) return [];

        const spilled = node.clientWidth > 0 ? node.scrollWidth - node.clientWidth : 0;

        return [box.right - width, -box.left, spilled];
      }),
    );
  });

const measureRow = (page: Page) =>
  page.locator(".fd-piece").evaluate((row) => {
    const outer = row.getBoundingClientRect();
    const boxes = [...row.children].map((child) => child.getBoundingClientRect());
    const [first, second] = boxes;

    return {
      outside: Math.max(0, ...boxes.flatMap((b) => [b.right - outer.right, outer.left - b.left])),
      beside: (second?.top ?? 0) < (first?.bottom ?? 0),
      firstLeft: first?.left ?? 0,
      secondLeft: second?.left ?? 0,
    };
  });

const rows = [
  "first",
  "last",
  "narrow",
  "longFirst",
  "longLast",
  "longControl",
  "longPlain",
  "rtl",
];

for (const setting of settings) {
  test(`Row keeps every child inside it at ${setting.name}`, async ({ page }) => {
    for (const name of rows) {
      await open(page, `RowExample/${name}`, setting);
      await expect.poll(async () => (await measureRow(page)).outside, name).toBeLessThan(1);
      await expect.poll(() => overflow(page), name).toBeLessThan(1);
    }
  });

  test(`no piece reaches past the screen at ${setting.name}`, async ({ page }) => {
    const paths = [
      "StackExample/long",
      "StackExample/form",
      "GridExample/narrow",
      "GridExample/medium",
      "GridExample/wide",
      "GridExample/longFitted",
      "HeadingExample/long",
      "TextExample/long",
    ];

    for (const path of paths) {
      await open(page, path, setting);
      await expect.poll(() => overflow(page), path).toBeLessThan(1);
    }
  });
}

test("a growing first child lets the control move below before it gets too narrow", async ({
  page,
}) => {
  await open(page, "RowExample/first", { width: 390 });
  await expect.poll(async () => (await measureRow(page)).beside).toBe(true);
  await open(page, "RowExample/narrow", { width: 320, large: true });
  await expect.poll(async () => (await measureRow(page)).beside).toBe(false);
});

test("a growing last child stays beside what comes before it", async ({ page }) => {
  await open(page, "RowExample/last", { width: 320 });
  await expect.poll(async () => (await measureRow(page)).beside).toBe(true);
});

test("Row runs right to left", async ({ page }) => {
  await open(page, "RowExample/rtl", { width: 390 });
  await expect
    .poll(async () => {
      const { firstLeft, secondLeft } = await measureRow(page);

      return firstLeft > secondLeft;
    })
    .toBe(true);
});

test("a fitted grid draws as many columns as fit", async ({ page }) => {
  const columns = () =>
    page.locator(".fd-piece").evaluate(
      (grid) =>
        getComputedStyle(grid)
          .gridTemplateColumns.split(" ")
          .filter((track) => track !== "0px").length,
    );

  const expected = [
    { width: 320, narrow: 2, medium: 1, wide: 1 },
    { width: 1280, narrow: 5, medium: 5, wide: 2 },
  ];

  for (const { width, ...counts } of expected) {
    for (const [name, count] of Object.entries(counts)) {
      await open(page, `GridExample/${name}`, { width });
      await expect.poll(columns, `${name} at ${width}px`).toBe(count);
    }
  }
});

test("a piece with the hidden attribute is not drawn", async ({ page }) => {
  for (const path of ["StackExample/plain", "RowExample/first", "GridExample/medium"]) {
    await open(page, path, { width: 390 });
    await page.locator(".fd-piece").evaluate((piece) => piece.setAttribute("hidden", ""));
    await expect(page.locator(".fd-piece")).toBeHidden();
  }
});

test("HiddenText changes the words of one live region and takes no room", async ({ page }) => {
  await open(page, "HiddenTextExample/status", { width: 390 });
  const status = page.getByRole("status");
  const frame = page.locator(".fd-piece-frame");
  const before = await frame.boundingBox();

  await status.evaluate((node) => {
    new MutationObserver(() => node.setAttribute("data-changed", "")).observe(node, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  await page.getByRole("button", { name: "Add milk" }).click();
  await expect(status).toHaveText("Added milk. 1 on the list.");
  await expect(status).toHaveAttribute("data-changed", "");
  await expect.poll(async () => (await status.boundingBox())?.width).toBeLessThanOrEqual(1);
  await expect.poll(async () => (await frame.boundingBox())?.height).toBe(before?.height);
  await expect(status).toMatchAriaSnapshot(`- status: Added milk. 1 on the list.`);
});

test("keeps Calendar options whole and selectable at 320px with 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(`${workbenchURL}SegmentedControlExample/five?bare`);
  const options = page.getByRole("radio");
  await expect(options).toHaveCount(5);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";

    return document.fonts.ready;
  });

  const labels = await options.evaluateAll((buttons) =>
    buttons.map((button) => {
      const range = document.createRange();
      const text = document.createTreeWalker(button, NodeFilter.SHOW_TEXT).nextNode();

      if (!text) throw new Error("Missing option label");
      range.selectNodeContents(text);
      const label = range.getBoundingClientRect();
      const box = button.getBoundingClientRect();

      return {
        lines: range.getClientRects().length,
        inside:
          label.left >= box.left &&
          label.right <= box.right &&
          box.left >= 0 &&
          box.right <= innerWidth,
      };
    }),
  );

  for (const label of labels) expect(label).toEqual({ lines: 1, inside: true });

  await page.getByRole("radio", { name: "Week" }).press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Month" })).toBeChecked();
});

test("compact actions keep larger targets on touch and in wall density", async ({
  browser,
  page,
}) => {
  const viewport = { width: 1280, height: 900 };

  await page.setViewportSize(viewport);
  const touch = page.getByRole("button", { name: "Save" });

  for (const example of ["primary", "compact"]) {
    await page.goto(`${workbenchURL}ButtonExample/${example}?bare`);
    await expect(touch).toHaveCSS("height", "44px");
    await expect(touch).toHaveCSS("border-top-width", "4px");
    await expect(touch).toHaveCSS("border-bottom-width", "4px");
    await expect(touch).toHaveCSS("padding-inline-start", "12px");
    await expect(touch).toHaveCSS("font-size", "16px");
  }

  const desktop = await browser.newPage({ viewport, hasTouch: false });

  try {
    await desktop.goto(`${workbenchURL}ButtonExample/compact?bare`);
    const save = desktop.getByRole("button", { name: "Save" });
    const icon = save.locator("svg");
    await expect(save).toHaveCSS("height", "36px");
    await expect(save).toHaveCSS("border-top-width", "0px");
    await expect(save).toHaveCSS("font-size", "14px");
    await expect(save).toHaveCSS("padding-inline-start", "12px");
    await expect(icon).toHaveCSS("width", "16px");

    await desktop.setViewportSize({ width: 1023, height: viewport.height });
    await expect(save).toHaveCSS("height", "44px");
    await expect(save).toHaveCSS("font-size", "16px");
    await expect(save).toHaveCSS("padding-inline-start", "12px");
    await expect(save).toHaveCSS("padding-block-start", "6px");
    await expect(icon).toHaveCSS("width", "20px");
    const target = await save.boundingBox();

    if (target === null) throw new Error("The save button must be visible");

    await expect(save).toHaveCSS("border-top-width", "4px");
    await expect(save).toHaveCSS("border-inline-start-width", "0px");
    await expect(save).toHaveCSS("border-top-left-radius", "8px 12px");
    await expect(save).toHaveCSS("background-clip", "padding-box");
    await desktop.mouse.click(target.x + target.width / 2, target.y + 1);
    await expect(desktop.getByRole("status")).toHaveText("Presses: 1");

    await desktop.setViewportSize(viewport);
    await desktop.locator("html").evaluate((root) => root.setAttribute("data-density", "wall"));
    await expect(save).toHaveCSS("height", "56px");
    await expect(save).toHaveCSS("border-top-width", "0px");
    await expect(save).toHaveCSS("font-size", "22px");
    await expect(save).toHaveCSS("padding-inline-start", "24px");
    await expect(icon).toHaveCSS("width", "28px");

    await desktop.goto(`${workbenchURL}LibraryIconButtonExample/compact?bare`);
    const more = desktop.getByRole("button", { name: "More" });
    await expect(more).toHaveCSS("width", "36px");
    await expect(more).toHaveCSS("height", "36px");
    await expect(more.locator("svg")).toHaveCSS("width", "16px");

    await desktop.setViewportSize({ width: 1023, height: viewport.height });
    await expect(more).toHaveCSS("width", "44px");
    await expect(more).toHaveCSS("height", "44px");
    await expect(more).toHaveCSS("border-width", "2px");
    await expect(more).toHaveCSS("border-top-left-radius", "10px");

    await desktop.setViewportSize(viewport);
    await desktop.locator("html").evaluate((root) => root.setAttribute("data-density", "wall"));
    await expect(more).toHaveCSS("width", "56px");
    await expect(more).toHaveCSS("height", "56px");
    await expect(more.locator("svg")).toHaveCSS("width", "28px");
  } finally {
    await desktop.close();
  }
});

test("Alert keeps a gap between the wall-sized icon and its title", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(`${workbenchURL}AlertExample/action?bare`);
  await page.locator("html").evaluate((root) => root.setAttribute("data-density", "wall"));
  const icon = page.getByRole("img", { name: "Error" });
  const title = page.getByText("Couldn't save the dinner", { exact: true });
  await expect(title).toHaveCSS("font-size", "28px");
  const glyph = await icon.boundingBox();
  const label = await title.boundingBox();

  if (!glyph || !label) throw new Error("Missing Alert icon or title");
  expect(label.x - (glyph.x + glyph.width)).toBeCloseTo(12, 1);
});

test("wall input text grows while label and inset spacing stay readable", async ({ page }) => {
  await page.goto(`${workbenchURL}InputExample/empty?bare`);
  const input = page.getByRole("textbox", { name: "Dinner name" });
  const label = page.getByText("Dinner name", { exact: true });
  await expect(input).toHaveCSS("height", "44px");
  await expect(input).toHaveCSS("font-size", "16px");
  await expect(label).toHaveCSS("font-size", "14px");
  await expect(label).toHaveCSS("font-weight", "600");

  await page.locator("html").evaluate((root) => root.setAttribute("data-density", "wall"));
  await expect(input).toHaveCSS("height", "56px");
  await expect(input).toHaveCSS("font-size", "22px");
  await expect(input).toHaveCSS("padding-inline-start", "24px");
});
