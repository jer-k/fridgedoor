import { expect, test, type Page } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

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

for (const id of ["person", "icons"]) {
  test(`keeps the ends of a one-line chip round, ${id}`, async ({ page }) => {
    await page.goto(`${workbenchURL}ChipsExample/${id}?bare`);
    const chip = page.getByRole("radio").first();

    const checkEnds = async () => {
      const { height, radii } = await chip.evaluate((node) => {
        const style = getComputedStyle(node);

        return {
          height: node.getBoundingClientRect().height,
          radii: [
            style.borderTopLeftRadius,
            style.borderBottomLeftRadius,
            style.borderTopRightRadius,
            style.borderBottomRightRadius,
          ].map(Number.parseFloat),
        };
      });

      expect(Math.min(...radii)).toBeGreaterThanOrEqual(height / 2);

      return height;
    };

    for (const root of ["100%", "200%"]) {
      await setText(page, "standard", wallText[0], root);
      await checkEnds();
    }

    for (const text of wallText) {
      for (const [root, size] of [
        ["100%", 44],
        ["200%", 88],
      ] as const) {
        await setText(page, "wall", text, root);
        expect(await checkEnds()).toBe(size);

        if (id === "person") {
          const avatar = chip.locator(".fd-ui-avatar");
          const scale = root === "100%" ? 1 : 2;

          await expect(avatar).toHaveCSS("width", `${36 * scale}px`);
          await expect(avatar.locator("span")).toHaveCSS("font-size", `${16 * scale}px`);
        }
      }
    }
  });
}

test("keeps wrapped wall targets separate and switches selection immediately by keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`${workbenchURL}ChipsExample/weekdays?bare`);
  await setText(page, "wall", wallText[0]);
  const days = page.getByRole("checkbox");
  await expect(days).toHaveCount(7);
  await page.evaluate(() => document.fonts.ready);

  const first = days.first();

  const nextRow = await days.evaluateAll((chips) => {
    const firstTop = chips[0]?.getBoundingClientRect().top;

    return chips.findIndex((chip) => chip.getBoundingClientRect().top !== firstTop);
  });

  expect(nextRow).toBeGreaterThan(0);

  const second = days.nth(nextRow);
  const above = await first.boundingBox();
  const below = await second.boundingBox();

  if (above === null || below === null) throw new Error("Missing wrapped chip");

  expect(below.y - above.y - above.height).toBe(12);
  const x = above.x + above.width / 2;
  const selected = await second.isChecked();

  await page.touchscreen.tap(x, above.y + above.height + 5);
  await expect(first).not.toBeChecked();
  await expect(second).toBeChecked({ checked: selected });
  await page.touchscreen.tap(x, below.y - 5);
  await expect(second).toBeChecked({ checked: !selected });
  await expect(first).not.toBeChecked();

  await first.press("Space");
  await expect(first).toBeChecked();
  await expect(first).toHaveCSS("transition-duration", "0s");
  await expect(second).toHaveCSS("transition-duration", "0s");
});
