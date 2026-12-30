import { expect, test, type Page } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";
import { settledSheet } from "../../support/settled-sheet.ts";

test.use({ viewport: { width: 320, height: 568 } });

const openOverlay = async (page: Page, opener: string) => {
  await page.getByRole("button", { name: opener }).tap();
  await settledSheet(page.getByRole("dialog", { name: "Dinner time" }));

  return page.getByRole("button", { name: /^Dinner time / });
};

const hour = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: "Hour" }).getByRole("radio", { name, exact: true });

for (const [key, opener] of [
  ["dialog", "Plan a late supper"],
  ["sheet", "Schedule the bath"],
] as const) {
  test(`keeps a time popup on screen and above its ${key}`, async ({ page }) => {
    await page.goto(`${workbenchURL}TimeInputExample/${key}?bare`);
    const button = await openOverlay(page, opener);
    const overlay = page.getByRole("dialog").filter({ has: button });
    const popup = page.locator(".fd-popup");
    const picked = hour(page, "6");

    await button.tap();
    await expect(picked).toBeFocused();
    await expect(popup).toBeInViewport({ ratio: 1 });
    await expect(picked).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(overlay).toBeVisible();

    await button.tap();
    await expect(picked).toBeFocused();

    await expect(popup.getByRole("button", { name: "Clear" })).toBeInViewport({ ratio: 1 });

    const done = await popup.getByRole("button", { name: "Done" }).boundingBox();

    expect(done).not.toBeNull();
    await page.mouse.click(done!.x + done!.width / 2, done!.y + done!.height / 2);
    await expect(popup).toHaveCount(0);
    await expect(overlay).toBeVisible();

    await button.tap();
    await expect(picked).toBeFocused();
    const before = await overlay.boundingBox();
    const column = page.getByRole("radiogroup", { name: "Hour" });
    const box = await column.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + 20);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + 200, { steps: 8 });
    await page.mouse.up();
    await page.mouse.wheel(0, 2000);
    await expect
      .poll(() =>
        column.evaluate((node) => node.scrollTop + node.clientHeight >= node.scrollHeight),
      )
      .toBe(true);
    expect(await overlay.boundingBox()).toEqual(before);

    await hour(page, "11").tap();
    await expect(button).toHaveText(/^11:30\sPM$/);
    await expect(popup).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);
  });
}

test("opens and picks by keyboard, and takes no typing", async ({ page }) => {
  await page.goto(`${workbenchURL}TimeInputExample/filled?bare`);
  const box = page.getByRole("button", { name: /^Dinner time / });

  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.getByText("Dinner time", { exact: true }).click();
  await expect(box).toBeFocused();
  await expect(page.locator(".fd-popup")).toHaveCount(0);

  for (const key of ["Enter", "Space", "ArrowDown", "ArrowUp"]) {
    await page.keyboard.press(key);
    await expect(hour(page, "6")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(".fd-popup")).toHaveCount(0);
    await expect(box).toBeFocused();
  }

  await page.keyboard.press("Enter");
  await expect(hour(page, "6")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(hour(page, "7")).toBeFocused();
  await expect(box).toHaveText(/^7:30\sPM$/);

  await page.getByRole("button", { name: "Clear" }).tap();
  await expect(page.locator(".fd-popup")).toHaveCount(0);
  await expect(box).toBeFocused();
  await expect(box).toHaveAccessibleName("Dinner time Choose time");
  await expect(page.getByRole("log")).toHaveText(/,null\]$/u);
});

test("a required empty box stops its form and takes focus", async ({ page }) => {
  await page.goto(`${workbenchURL}TimeInputExample/requiredForm?bare`);
  const box = page.getByRole("button", { name: /^Leave by / });

  await expect(box).toHaveAccessibleDescription("Required");
  await page.getByRole("button", { name: "Save" }).tap();
  await expect(box).toBeFocused();
  await expect(page.getByRole("status")).toBeEmpty();

  await box.tap();
  await hour(page, "5").tap();
  await page.getByRole("button", { name: "Done" }).tap();
  await page.getByRole("button", { name: "Save" }).tap();
  await expect(page.getByRole("status")).toHaveText("Saved 05:00");
});

test("keeps noon clear of the clock when wall text is enlarged", async ({ page }) => {
  await page.goto(`${workbenchURL}TimeInputExample/noon?bare`);
  await page.locator("html").evaluate((node) => {
    node.dataset.density = "wall";
    node.style.fontSize = "200%";
  });
  const box = page.getByRole("button", { name: "Lunch time 12:00 PM" });

  await expect(box).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  for (const { viewport, field, lines } of [
    { viewport: 390, field: "100%", lines: 1 },
    { viewport: 320, field: "100%", lines: 2 },
    { viewport: 320, field: "202px", lines: 2 },
  ]) {
    await page.setViewportSize({ width: viewport, height: 740 });
    await box.evaluate((node, width) => {
      node.parentElement!.style.width = width;
    }, field);

    const layout = await box.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node.querySelector("[dir=auto]")!);
      const icon = node.querySelector("svg")!.getBoundingClientRect();

      const digits = range.cloneRange();
      digits.setEnd(digits.startContainer.firstChild!, 5);

      return {
        gap: icon.left - range.getBoundingClientRect().right,
        digits: digits.getClientRects().length,
        lines: new Set([...range.getClientRects()].map((rect) => rect.top)).size,
      };
    });

    expect(layout.gap).toBeGreaterThan(0);
    expect(layout.digits).toBe(1);
    expect(layout.lines).toBe(lines);
  }
});

test("keeps Clear and Done whole at 200% text on the wall", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${workbenchURL}TimeInputExample/dialog?bare`);
  await page.locator("html").evaluate((node) => {
    node.dataset.density = "wall";
    node.style.fontSize = "200%";
  });
  const trigger = await openOverlay(page, "Plan a late supper");
  await trigger.tap();
  const popup = page.locator(".fd-popup");

  for (const name of ["Clear", "Done"]) {
    const button = popup.getByRole("button", { name });

    await expect(button).toBeInViewport({ ratio: 1 });
    expect(
      await button.evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);

        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      }),
    ).toBeLessThanOrEqual(2);
  }

  expect(await popup.evaluate((node) => node.scrollHeight <= node.clientHeight)).toBe(true);
});

test("opens beside its box in landscape, with Done on screen", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(`${workbenchURL}TimeInputExample/dialog?bare`);
  await page.locator("html").evaluate((node) => {
    node.dataset.density = "wall";
  });
  const trigger = await openOverlay(page, "Plan a late supper");
  await trigger.tap();
  const popup = page.locator(".fd-popup");

  await expect(popup.getByRole("button", { name: "Done" })).toBeInViewport({ ratio: 1 });
  expect(await popup.evaluate((node) => node.scrollHeight <= node.clientHeight)).toBe(true);
});
