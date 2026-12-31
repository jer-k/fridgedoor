import { expect, test, type Page } from "../../../support/browser-test.ts";
import { contrast } from "../../../support/contrast.ts";
import { workbenchURL } from "../../../../playwright.config.ts";

async function openPicker(page: Page, caseName: string) {
  await page.goto(`${workbenchURL}MemberPickerExample/${caseName}?bare`);

  return page.getByRole("radiogroup", { name: "Filter by person" });
}

test("selects one person by keyboard or touch and can return to Everyone", async ({ page }) => {
  const group = await openPicker(page, "selected");
  const everyone = group.getByRole("radio", { name: "Everyone", exact: true });
  const sam = group.getByRole("radio", { name: "Sam Okafor", exact: true });
  const noa = group.getByRole("radio", { name: "Noa Chen", exact: true });
  const checked = group.getByRole("radio", { checked: true });

  await expect(sam).toBeChecked();
  await expect(sam).toHaveAttribute("tabindex", "0");
  await expect(everyone).toHaveAttribute("tabindex", "-1");

  await sam.press("ArrowRight");
  await expect(noa).toBeFocused();
  await expect(noa).toBeChecked();
  await expect(noa).toHaveCSS("outline-style", "solid");
  await expect(checked).toHaveCount(1);

  await noa.press("ArrowRight");
  await expect(everyone).toBeFocused();
  await expect(everyone).toBeChecked();

  await sam.tap();
  await expect(sam).toBeChecked();
  await everyone.focus();
  await page.keyboard.press("Space");
  await expect(everyone).toBeChecked();
  await expect(checked).toHaveCount(1);
});

test("follows right-to-left order and reverses horizontal arrow keys", async ({ page }) => {
  const group = await openPicker(page, "rtl");
  const everyone = group.getByRole("radio", { name: "Everyone", exact: true });
  const lina = group.getByRole("radio", { name: "لينا منصور", exact: true });

  await expect(group).toHaveCSS("direction", "rtl");
  await everyone.press("ArrowLeft");
  await expect(lina).toBeFocused();
  await expect(lina).toBeChecked();
  await lina.press("ArrowRight");
  await expect(everyone).toBeChecked();
});

test("wraps the roster and long names on a narrow touch display", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const group = await openPicker(page, "long-names");
  const first = group.getByRole("radio", { name: "Everyone", exact: true });
  const long = group.getByRole("radio", { name: /^Alexandria Rose Montgomery/ });
  const last = group.getByRole("radio", { name: "Dara Kim", exact: true });

  await expect(group.getByRole("radio")).toHaveCount(11);
  await expect(long).toBeChecked();
  await expect(first).toHaveCSS("height", "36px");
  await expect(last).toHaveCSS("height", "36px");
  await expect(last).toHaveCSS("padding-inline-start", "10px");
  await expect(last).toHaveCSS("padding-inline-end", "10px");
  const firstBox = await first.boundingBox();
  const lastBox = await last.boundingBox();
  expect(lastBox!.y).toBeGreaterThan(firstBox!.y);
  expect(await group.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(320);
  expect(await long.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);

  await last.tap();
  await expect(last).toBeChecked();

  await page.locator("html").evaluate((root) => {
    root.style.fontSize = "200%";
  });

  await long.tap();
  await expect(long).toBeChecked();

  const single = (await first.boundingBox())!;
  const wrapped = (await long.boundingBox())!;

  expect(wrapped.height).toBeGreaterThan(single.height);
  await expect(long).toHaveCSS("border-radius", `${single.height / 2}px`);
  expect(await group.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(320);
});

test("inherits wall sizing and can clear a stale selection", async ({ page }) => {
  const wall = await openPicker(page, "wall");
  const ari = wall.getByRole("radio", { name: "Ari Soto", exact: true });
  await expect(ari).toHaveCSS("min-height", "44px");
  const box = (await ari.boundingBox())!;

  for (const offset of [-27, 27]) {
    const hit = await ari.evaluate(
      (chip, [x, y]) => chip.contains(document.elementFromPoint(x!, y!)),
      [box.x + box.width / 2, box.y + box.height / 2 + offset],
    );

    expect(hit).toBe(true);
  }

  const group = await openPicker(page, "removed");
  const everyone = group.getByRole("radio", { name: "Everyone", exact: true });
  await expect(group.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(everyone).toHaveAttribute("tabindex", "0");
  await everyone.tap();
  await expect(everyone).toBeChecked();
});

test("keeps checked and unchecked labels readable in both household themes", async ({ page }) => {
  const group = await openPicker(page, "selected");
  const sam = group.getByRole("radio", { name: "Sam Okafor", exact: true });
  const everyone = group.getByRole("radio", { name: "Everyone", exact: true });

  await expect(sam).toBeChecked();

  for (const theme of ["light", "dark"]) {
    await page.locator("html").evaluate((root, value) => {
      root.dataset.theme = value;
    }, theme);

    await expect.poll(async () => (await contrast(sam)).ratio).toBeGreaterThanOrEqual(4.5);
    await expect.poll(async () => (await contrast(everyone)).ratio).toBeGreaterThanOrEqual(4.5);
  }
});
