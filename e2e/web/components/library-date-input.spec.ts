import { expect, test, type Page } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test.use({ viewport: { width: 320, height: 568 } });

const open = async (page: Page, key: string, opener: string) => {
  await page.goto(`${workbenchURL}DateInputExample/${key}?bare`);
  await page.getByRole("button", { name: opener }).tap();

  return page.getByRole("button", { name: "Choose date for Party date" });
};

for (const [key, opener] of [
  ["dialog", "Add a school trip"],
  ["sheet", "Plan the picnic"],
] as const) {
  test(`keeps a date popup on screen and above its ${key}`, async ({ page }) => {
    const button = await open(page, key, opener);
    const overlay = page.getByRole("dialog").filter({ has: button });
    const popup = page.locator(".fd-popup");
    const picked = page.getByRole("button", { name: /December 22, 2026/ });

    await button.tap();
    await expect(picked).toBeFocused();
    await expect(popup).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(overlay).toBeVisible();

    await button.tap();
    await expect(popup).toBeInViewport({ ratio: 1 });

    const done = await page
      .getByRole("button", { name: "Done", includeHidden: true })
      .boundingBox();

    expect(done).not.toBeNull();
    await page.mouse.click(done!.x + done!.width / 2, done!.y + done!.height / 2);
    await expect(popup).toHaveCount(0);
    await expect(overlay).toBeVisible();

    await button.tap();
    const before = await overlay.boundingBox();
    const box = await popup.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + 100, box!.y + 120);
    await page.mouse.down();
    await page.mouse.move(box!.x + 100, box!.y + 320, { steps: 8 });
    expect(await overlay.boundingBox()).toEqual(before);
    await page.mouse.up();

    await page.getByRole("button", { name: /December 24, 2026/ }).tap();
    await expect(page.getByRole("textbox", { name: "Party date" })).toHaveValue("12/24/2026");
    await expect(button).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(overlay).toHaveCount(0);
  });
}

test("keeps focus in the month when its button reaches the limit", async ({ page }) => {
  await page.goto(`${workbenchURL}DateInputExample/limits?bare`);
  await page.getByRole("button", { name: "Choose date for Visit date" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /December 22, 2026/ })).toBeFocused();
  await page.getByRole("button", { name: "Next month" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Previous month" })).toBeFocused();
});

test("opens by keyboard on the value's day after typing or browsing another month", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}DateInputExample/filled?bare`);
  const input = page.getByRole("textbox", { name: "Party date" });
  const button = page.getByRole("button", { name: "Choose date for Party date" });
  const typed = page.getByRole("button", { name: /March 4, 2027/ });

  await input.fill("3/4/2027");
  await input.press("Enter");
  await button.press("Enter");
  await expect(typed).toBeFocused();

  await page.getByRole("button", { name: "Next month" }).press("Enter");
  await expect(page.getByText("April 2027")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".fd-popup")).toHaveCount(0);
  await button.press("Enter");
  await expect(typed).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("03/11/2027");
});
