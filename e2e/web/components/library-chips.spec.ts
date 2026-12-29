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
      }
    }
  });
}
