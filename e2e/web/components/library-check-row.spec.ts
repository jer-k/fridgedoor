import { expect, test, type Locator, type Page } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

const open = (page: Page, name: string) => page.goto(`${workbenchURL}CheckRowExample/${name}?bare`);

const box = (page: Page, name: string) => page.getByRole("checkbox", { name, exact: true });

const wall = (page: Page) =>
  page.evaluate(() => document.documentElement.setAttribute("data-density", "wall"));

const layout = (row: Locator) =>
  row.evaluate((node) => {
    const square = node.firstElementChild?.getBoundingClientRect();
    const title = node.querySelector("[dir=auto]")?.getBoundingClientRect();
    const own = node.getBoundingClientRect();

    return {
      height: own.height,
      besideTitle: square !== undefined && title !== undefined && square.right <= title.left,
      level: square !== undefined && square.top >= own.top && square.bottom <= own.bottom,
      overflow: node.scrollWidth - node.clientWidth,
    };
  });

test("ticks from anywhere on the row, by touch and by keyboard", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page, "chores");
  const row = box(page, "Pack swim bag, Max · Morning");
  const square = row.locator(".fd-checkbox");
  const mark = row.locator(".fd-checkbox-mark");
  await expect(row).not.toBeChecked();
  await expect(mark).toHaveCSS("scale", "0.7");
  await expect(mark).toHaveCSS("transition-duration", /^0\.12s(?:,|$)/u);

  const size = await row.boundingBox();

  if (size === null) throw new Error("Missing row");

  await row.tap({ position: { x: size.width - 4, y: size.height / 2 } });
  await expect(row).toBeChecked();
  await expect(row.getByText("Pack swim bag")).toHaveCSS("text-decoration-line", "line-through");

  await row.focus();
  await page.keyboard.press("Space");
  await expect(row).not.toBeChecked();
  await expect(row).toBeFocused();
  await expect(square).toHaveCSS("transition-duration", "0s");
  await expect(mark).toHaveCSS("transition-duration", "0s");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(mark).toHaveCSS("scale", "none");
});

test("disables loading and unavailable rows", async ({ page }) => {
  await open(page, "chores");
  const saving = box(page, "Set the table, Ada, Max");
  await expect(saving).toHaveAttribute("aria-busy", "true");
  await expect(saving).toBeDisabled();
  await expect(saving).toHaveAccessibleDescription("Saving…");
  const spinner = saving.locator("span:has(> svg)");
  await expect(spinner).toBeVisible();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(spinner).toHaveCSS("animation-name", "fd-ui-spin");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(spinner).toHaveCSS("animation-name", "fd-ui-busy");
  await saving.focus();
  await expect(saving).not.toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await saving.click({ force: true });
  await expect(saving).not.toBeChecked();
  await expect(page.getByRole("status")).toHaveText("Sent:");

  const skipped = box(page, "Water the herbs");
  await expect(skipped).toHaveAttribute("disabled", "");
  await expect(skipped).toHaveAccessibleDescription("Skipped");
  await skipped.focus();
  await expect(skipped).not.toBeFocused();
});

test("keeps a button beside the row separate from the checkbox", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, "aisle");
  const row = box(page, "Milk");
  const move = page.getByRole("button", { name: "Move Milk" });
  await expect(row.locator("button")).toHaveCount(0);
  await move.tap();
  await expect(row).not.toBeChecked();
  await expect(page.getByRole("status")).toHaveText("Sent: move milk");

  const left = await row.boundingBox();
  const right = await move.boundingBox();
  expect(left && right && left.x + left.width <= right.x).toBe(true);
});

for (const density of ["standard", "wall"] as const) {
  test(`keeps the box beside its text and rows large enough, ${density}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });

    for (const name of ["chores", "items", "aisle"]) {
      await open(page, name);

      if (density === "wall") await wall(page);

      const rows = page.getByRole("checkbox");
      await expect(rows.first()).toBeVisible();

      for (const row of await rows.all()) {
        const drawn = await layout(row);
        expect(drawn.height).toBeGreaterThanOrEqual(density === "wall" ? 56 : 44);
        expect(drawn).toMatchObject({ besideTitle: true, level: true, overflow: 0 });
      }

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
    }
  });
}
