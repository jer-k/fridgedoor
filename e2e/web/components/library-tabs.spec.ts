import { expect, test, type Locator } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

const textLeft = (element: Locator) =>
  element.evaluate((node) => {
    const range = node.ownerDocument.createRange();

    range.selectNodeContents(node);

    return range.getBoundingClientRect().left;
  });

for (const { width, height, density } of [
  { width: 320, height: 700, density: "standard" },
  { width: 1280, height: 800, density: "wall" },
]) {
  test(`lines up tab text with card text, and marks the selected tab in forced colors, at ${width}px, ${density}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`${workbenchURL}TabsExample/card?bare`);
    await page.evaluate((value) => {
      document.documentElement.dataset.density = value;
    }, density);
    const tab = page.getByRole("tab", { name: "Board" });
    const line = page.getByText("Board for this household");

    await expect(line).toBeVisible();
    await expect
      .poll(async () => Math.abs((await textLeft(tab)) - (await textLeft(line))))
      .toBeLessThan(0.5);

    const other = page.getByRole("tab", { name: "My routine" });

    await tab.press("ArrowRight");
    await expect(other).toBeFocused();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tablist").locator("..")).toHaveCSS("mask-image", "none");

    const ring = await other.evaluate((node) => {
      const style = getComputedStyle(node, "::after");
      const outside = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);

      return {
        width: parseFloat(style.outlineWidth),
        clearance: Math.min(parseFloat(style.left), parseFloat(style.bottom)) - outside,
      };
    });

    expect(ring.width).toBe(3);
    expect(ring.clearance).toBeGreaterThan(0);

    await expect(tab).toHaveCSS("text-decoration-line", "none");
    await page.emulateMedia({ forcedColors: "active" });

    if (await page.evaluate(() => matchMedia("(forced-colors: active)").matches)) {
      await expect(tab).toHaveCSS("text-decoration-line", "underline");
      await expect(other).toHaveCSS("text-decoration-line", "none");
      await other.click();
      await expect(other).toHaveCSS("text-decoration-line", "underline");
      await expect(tab).toHaveCSS("text-decoration-line", "none");
    }
  });
}

test("reversing tabs without resizing the strip keeps the selection visible and focus on the action", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}TabsExample/eight?bare`);
  const selected = page.getByRole("tab", { name: "Pets", selected: true });
  const reverse = page.getByRole("button", { name: "Reverse order" });

  await expect(selected).toBeInViewport({ ratio: 0.99 });
  await page.evaluate(() => document.fonts.ready);
  await reverse.focus();

  for (const first of ["Errands", "Kitchen"]) {
    await page.keyboard.press("Enter");
    await expect(page.getByRole("tab").first()).toHaveText(first);
    await expect(selected).toBeInViewport({ ratio: 0.99 });
    await expect(reverse).toBeFocused();
  }
});

for (const direction of ["ltr", "rtl"]) {
  test(`keeps keyboard focus clear of the fading scroll edges in ${direction}`, async ({
    page,
  }) => {
    const rtl = direction === "rtl";
    await page.goto(`${workbenchURL}TabsExample/${rtl ? "rtl" : "eight"}?bare`);
    await page.evaluate(() => {
      document.documentElement.dataset.density = "wall";
    });
    const strip = page.getByRole("tablist").locator("..");
    const selected = page.getByRole("tab", { name: "Pets", selected: true });

    const edges = () =>
      strip.evaluate((node) => [
        node.hasAttribute("data-overflow-left"),
        node.hasAttribute("data-overflow-right"),
      ]);

    await expect(selected).toBeInViewport({ ratio: 0.99 });
    await expect(strip).not.toHaveCSS("mask-image", "none");
    await selected.press("Home");
    await expect(page.getByRole("tab").first()).toBeFocused();
    await expect.poll(edges).toEqual([rtl, !rtl]);
    await page.keyboard.press("End");
    await expect(page.getByRole("tab").last()).toBeFocused();
    await expect.poll(edges).toEqual([!rtl, rtl]);

    const previous = rtl ? "ArrowRight" : "ArrowLeft";
    await page.keyboard.press(previous);
    await page.keyboard.press(previous);
    const garage = page.getByRole("tab", { name: "Garage" });
    await expect(garage).toBeFocused();
    await expect(garage).toBeInViewport({ ratio: 0.99 });
    await expect.poll(edges).toEqual([true, true]);
    await expect(selected).toHaveCount(1);
  });
}
