import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test("swatches share a Tab stop and arrows wrap even with a saved custom color", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}ColorPickerExample/custom?bare`);

  const palette = page.getByRole("radiogroup", { name: "Color" });
  const custom = palette.getByRole("radio", { name: "Custom color" });
  const chooser = page.getByRole("button", { name: "Choose another color" });

  const input = page.locator('input[type="color"]');

  await expect(custom).toBeChecked();
  await expect(input).toHaveValue("#ab407d");
  await page.keyboard.press("Tab");
  await expect(custom).toBeFocused();

  for (const [key, name] of [
    ["ArrowRight", "Forest"],
    ["ArrowLeft", "Slate"],
    ["ArrowUp", "Brown"],
    ["ArrowDown", "Slate"],
  ] as const) {
    await page.keyboard.press(key);

    const choice = palette.getByRole("radio", { name });

    await expect(choice).toBeChecked();
    await expect(choice).toBeFocused();
  }

  await page.keyboard.press("Tab");
  await expect(chooser).toBeFocused();
  await input.evaluate((node) =>
    node.addEventListener("click", (event) => {
      event.preventDefault();
      node.setAttribute("data-opened", "yes");
    }),
  );
  await page.keyboard.press("Enter");
  await expect(input).toHaveAttribute("data-opened", "yes");
  await expect(input).toHaveValue("#5f6b76");
  await input.evaluate((node: HTMLInputElement) => {
    node.value = "#13579b";
    node.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(custom).toBeChecked();
  await expect(chooser).toBeFocused();
  await palette.getByRole("radio", { name: "Mint" }).tap();
  await expect(input).toHaveValue("#8acfb2");
  await expect(custom).toHaveCount(0);
});

test("swatches contain the checkmark and fit on narrow screens with enlarged text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(`${workbenchURL}ColorPickerExample/custom?bare`);
  const swatches = page.getByRole("radio");
  await expect(swatches).toHaveCount(12);
  const selected = page.getByRole("radio", { checked: true });
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-density", "standard");
    document.documentElement.style.fontSize = "200%";
  });

  const checkmark = selected.locator("svg");
  await expect(checkmark).toBeVisible();

  const inset = await checkmark.evaluate((icon) => {
    const circle = icon.parentElement?.getBoundingClientRect();

    if (!circle) throw new Error("Missing checkmark background");
    const mark = icon.getBoundingClientRect();

    return Math.min(
      mark.left - circle.left,
      circle.right - mark.right,
      mark.top - circle.top,
      circle.bottom - mark.bottom,
    );
  });

  expect(inset).toBeGreaterThan(0);

  await page.evaluate(() => {
    document.documentElement.setAttribute("data-density", "wall");
    document.documentElement.style.fontSize = "24px";
  });

  const visibleColor = await selected.evaluate((button) => {
    const swatch = button.firstElementChild;
    const check = swatch?.firstElementChild;

    return swatch && check && swatch.clientWidth - check.clientWidth;
  });

  expect(visibleColor).toBeGreaterThanOrEqual(8);

  const targets = swatches.or(page.getByRole("button", { name: "Choose another color" }));

  const fits = await targets.evaluateAll((items) => {
    const rects = items.map((item) => item.getBoundingClientRect());

    return rects.every(
      (a, i) =>
        a.width >= 56 &&
        a.height >= 56 &&
        a.left >= 0 &&
        a.right <= innerWidth &&
        rects
          .slice(i + 1)
          .every(
            (b) => a.bottom <= b.top || b.bottom <= a.top || a.right <= b.left || b.right <= a.left,
          ),
    );
  });

  expect(fits).toBe(true);
});
