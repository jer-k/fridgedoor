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
