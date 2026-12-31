import { expect, test } from "../support/browser-test.ts";

test("loads the app and reports a healthy database", async ({ page }) => {
  const database = process.env["TEST_DATABASE_URL"] === undefined ? "sqlite" : "pg";

  await page.goto("/?view=by-person");
  await expect(page).toHaveURL(/\/tasks\?view=by-person$/);
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await expect(navigation.getByRole("link", { name: "Tasks" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await navigation.getByRole("link", { name: "Settings" }).tap();
  await expect(page.getByRole("heading", { name: "About" })).toBeVisible();
  await expect(page.getByText(`Connected · ${database}`, { exact: true })).toBeVisible();
});

test("keeps phone navigation links separate and clears the end of the page @phone", async ({
  page,
}) => {
  await page.goto("/settings");
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  const links = navigation.getByRole("link");
  await expect(links).toHaveText(["Today", "Calendar", "Tasks", "Lists", "Meals", "Settings"]);
  await expect(navigation.getByRole("link", { name: "Settings" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const footer = page.getByText(/^App version /);
  await expect(footer).toBeVisible();

  for (const [width, height, columns, fontSize, wall] of [
    [320, 568, 3, 16],
    [390, 844, 6, 16],
    [390, 844, 3, 24],
    [320, 760, 2, 32],
    [320, 500, 2, 24, true],
    [390, 844, 3, 16, true],
    [433, 844, 6, 16, true],
    [401, 844, 6, 14, true],
  ] as const) {
    if (wall && !page.url().includes("density=wall")) {
      await page.goto("/settings?density=wall");
      await expect(footer).toBeVisible();
    }

    await page.setViewportSize({ width, height });
    await page.evaluate(async (size) => {
      document.documentElement.style.fontSize = `${size}px`;
      await document.fonts.ready;
    }, fontSize);

    const boxes = await links.evaluateAll((anchors) => {
      const range = document.createRange();

      return anchors.map((anchor) => {
        const { left, right, top, width, height } = anchor.getBoundingClientRect();
        range.selectNodeContents(anchor);
        const text = range.getBoundingClientRect();
        const textInset = Math.min(text.left - left, right - text.right);

        return { left, right, top, width, height, textInset };
      });
    });

    expect(new Set(boxes.map((box) => box.top)).size).toBe(6 / columns);

    for (const [index, box] of boxes.entries()) {
      expect(box.width).toBeGreaterThanOrEqual(wall ? 56 : 44);
      expect(box.height).toBeGreaterThanOrEqual(wall ? 56 : 44);
      expect(box.left).toBeGreaterThanOrEqual(wall ? 6 : 0);
      expect(box.right).toBeLessThanOrEqual(wall ? width - 6 : width);
      expect(box.textInset).toBeGreaterThanOrEqual(wall ? 6 : 1);

      if (index % columns !== 0) {
        const previous = boxes[index - 1]!;
        expect(box.top).toBe(previous.top);
        expect(box.left - previous.right).toBeGreaterThanOrEqual(fontSize / 4);
      }
    }

    if (columns === 2) {
      const clock = page.getByRole("region", { name: "Dim clock" });
      const toggle = clock.getByRole("checkbox", { name: "Enable dim clock" });
      await expect(toggle).toBeEnabled();
      await expect(toggle).not.toBeChecked();
      await toggle.press("Space");
      await expect(toggle).toBeChecked();
      const save = clock.getByRole("button", { name: "Save schedule" });
      await expect(save).toBeEnabled();

      for (const control of [clock.getByLabel("Start time"), save]) {
        await control.focus();
        await expect(control).toBeFocused();
        await expect
          .poll(async () => {
            const field = (await control.boundingBox())!;
            const bar = (await navigation.boundingBox())!;

            return Math.min(field.y, bar.y - field.y - field.height);
          })
          .toBeGreaterThanOrEqual(0);
      }

      await toggle.press("Space");
    }

    await expect
      .poll(async () => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const bar = (await navigation.boundingBox())!;
        const end = (await footer.boundingBox())!;

        return bar.y - (end.y + end.height);
      })
      .toBeGreaterThanOrEqual(16);
  }
});

test("a component's own CSS comes after the library's utilities", async ({ page }) => {
  await page.goto("/calendar");

  const { lastUtility, firstComponentRule } = await page.evaluate(() => {
    const selectors: string[] = [];

    const collect = (rules: CSSRuleList, inUtilities: boolean) => {
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule) {
          if (inUtilities) selectors.push(rule.selectorText);
        } else if (rule instanceof CSSGroupingRule) {
          collect(
            rule.cssRules,
            inUtilities || (rule instanceof CSSLayerBlockRule && rule.name === "utilities"),
          );
        }
      }
    };

    for (const sheet of document.styleSheets) collect(sheet.cssRules, false);

    return {
      lastUtility: selectors.findLastIndex((selector) => /^\.(?!fd-)/u.test(selector)),
      firstComponentRule: selectors.findIndex((selector) => selector.startsWith(".fd-")),
    };
  });

  expect(lastUtility).toBeGreaterThan(0);
  expect(firstComponentRule).toBeGreaterThan(lastUtility);
});
