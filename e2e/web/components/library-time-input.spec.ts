import { expect, test, type Page } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test.use({ viewport: { width: 320, height: 568 } });

const open = async (page: Page, key: string, opener: string) => {
  await page.goto(`${workbenchURL}TimeInputExample/${key}?bare`);
  await page.getByRole("button", { name: opener }).tap();

  return page.getByRole("button", { name: "Choose time for Dinner time" });
};

const hour = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: "Hour" }).getByRole("radio", { name, exact: true });

for (const [key, opener] of [
  ["dialog", "Plan a late supper"],
  ["sheet", "Schedule the bath"],
] as const) {
  test(`keeps a time popup on screen and above its ${key}`, async ({ page }) => {
    const button = await open(page, key, opener);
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

    const done = await popup
      .getByRole("button", { name: "Done" })
      .boundingBox();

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
    await expect(page.getByRole("textbox", { name: "Dinner time" })).toHaveValue(/^11:30\sPM$/);
    await expect(popup).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);
  });
}

test("opens by keyboard on a typed time and picks with the arrow keys", async ({ page }) => {
  await page.goto(`${workbenchURL}TimeInputExample/filled?bare`);
  const input = page.getByRole("textbox", { name: "Dinner time" });
  const button = page.getByRole("button", { name: "Choose time for Dinner time" });

  await button.press("Enter");
  await expect(hour(page, "6")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".fd-popup")).toHaveCount(0);
  await input.fill("9:42 am");
  await input.press("Enter");
  await button.press("Enter");
  await expect(hour(page, "9")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(hour(page, "10")).toBeFocused();
  await expect(input).toHaveValue(/^10:42\sAM$/);
});
