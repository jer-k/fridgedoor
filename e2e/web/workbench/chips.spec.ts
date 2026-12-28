import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test("keeps wall chips slim with tap areas that don't overlap", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${workbenchURL}ChipsExample/twelve?bare`);
  await page.locator("html").evaluate((root) => root.setAttribute("data-density", "wall"));
  const chips = page.getByRole("checkbox");
  await expect(chips).toHaveCount(12);
  await expect(chips.first()).toHaveCSS("height", "44px");
  await expect(chips.first()).toHaveCSS("font-size", "20px");

  const misses = await chips.evaluateAll((elements) => {
    const found: Array<string> = [];

    for (const chip of elements) {
      chip.scrollIntoView({ block: "center" });
      const box = chip.getBoundingClientRect();

      for (const y of [box.top - 4.5, box.bottom + 4.5]) {
        const hit = document.elementFromPoint(box.left + box.width / 2, y);

        if (hit?.closest('[role="checkbox"]') !== chip) found.push(chip.textContent);
      }
    }

    return found;
  });

  expect(misses).toEqual([]);
});
