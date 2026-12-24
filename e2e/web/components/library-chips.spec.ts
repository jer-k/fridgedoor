import { expect, test, type Page } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

/** The wall's text at 1280px wide and at 1920px. */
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

for (const id of ["parts", "person", "icons"]) {
  test(`keeps the ends of a one-line chip round, ${id}`, async ({ page }) => {
    await page.goto(`${workbenchURL}ChipsExample/${id}?bare`);
    const chip = page.getByRole("radio").first();

    const look = () =>
      chip.evaluate((node) => ({
        height: node.getBoundingClientRect().height,
        radius: Number.parseFloat(getComputedStyle(node).borderTopLeftRadius),
      }));

    for (const [density, radius] of [
      ["standard", 22],
      ["wall", 28],
    ] as const) {
      for (const root of ["100%", "200%"]) {
        await setText(page, density, wallText[0], root);
        expect((await look()).radius).toBe(radius);
      }
    }

    await setText(page, "wall", wallText[1]);
    const { height, radius } = await look();

    expect(height).toBeGreaterThan(60);
    expect(radius).toBeGreaterThanOrEqual(height / 2 - 0.1);
    expect(radius).toBeLessThan(35);
  });
}
