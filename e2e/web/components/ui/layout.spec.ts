import { expect, test } from "@playwright/test";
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
  { name: "wall density at 1280px", width: 1280, wall: true },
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

/**
 * How far anything reaches past the screen's sides, or spills out of its own
 * box, in pixels.
 */
const overflow = (page: Page, contents = true) =>
  page.evaluate((spills) => {
    const width = document.documentElement.clientWidth;

    return Math.max(
      0,
      ...[...document.querySelectorAll(".fd-piece-example *")].flatMap((node) => {
        const box = node.getBoundingClientRect();

        if (box.width <= 1) return [];

        const spilled = spills && node.clientWidth > 0 ? node.scrollWidth - node.clientWidth : 0;

        return [box.right - width, -box.left, spilled];
      }),
    );
  }, contents);

/** How far a Row's children reach outside it, and where its two children sit. */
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

  test(`fixed grid columns stay on the screen at ${setting.name}`, async ({ page }) => {
    for (const name of ["two", "three", "four", "longFixed"]) {
      await open(page, `GridExample/${name}`, setting);
      await expect.poll(() => overflow(page, false), name).toBeLessThan(1);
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

test("gaps are the spacing tokens, and grow on walls", async ({ page }) => {
  const read = () =>
    page
      .locator(".fd-piece")
      .evaluateAll((stacks) =>
        stacks.map((stack) => Math.round(Number.parseFloat(getComputedStyle(stack).rowGap))),
      );

  await open(page, "StackShowcase/all", { width: 1280 });
  await expect.poll(read).toEqual([4, 8, 12, 16, 24]);
  await page.evaluate(() => (document.documentElement.dataset["density"] = "wall"));
  await expect.poll(read).toEqual([5, 11, 16, 21, 32]);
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
    { width: 390, narrow: 2, medium: 1, wide: 1 },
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
  for (const path of ["StackExample/plain", "RowExample/first", "GridExample/two"]) {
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
