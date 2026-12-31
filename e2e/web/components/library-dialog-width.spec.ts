import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

const cases = [
  { density: "standard", screen: 1280, dialog: 576 },
  { density: "standard", screen: 1920, dialog: 576 },
  { density: "wall", screen: 1024, dialog: 576 },
  { density: "wall", screen: 1280, dialog: 576 },
  { density: "wall", screen: 1600, dialog: 655 },
  { density: "wall", screen: 1920, dialog: 733 },
] as const;

test("widens with wall text and keeps equal space above and below the field", async ({ page }) => {
  await page.goto(`${workbenchURL}DialogExample/short?bare`);
  await page.getByRole("button").first().click();
  const dialog = page.getByRole("dialog");

  await expect(dialog).toBeVisible();

  for (const { density, screen, dialog: width } of cases) {
    await page.setViewportSize({ width: screen, height: 900 });
    await page.evaluate((density) => {
      document.documentElement.dataset["density"] = density;
    }, density);
    await expect
      .poll(() => dialog.evaluate((node) => Number.parseFloat(getComputedStyle(node).width)))
      .toBeCloseTo(width, 0);
  }

  const gaps = await dialog.evaluate((panel) => {
    const header = panel.querySelector(".fd-dialog-header")!;
    const field = header.nextElementSibling!.getBoundingClientRect();
    const title = panel.querySelector("h2")!.getBoundingClientRect();
    const action = panel.querySelector("button")!.getBoundingClientRect();

    return {
      above: field.top - title.bottom,
      below: action.top - field.bottom,
    };
  });

  expect(gaps.below, "a hidden scroll divider must not add a gap").toBeCloseTo(gaps.above, 0);
});
