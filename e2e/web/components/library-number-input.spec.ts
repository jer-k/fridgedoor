import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test("stepper buttons are named for their field, and Tab passes them by", async ({ page }) => {
  await page.goto(`${workbenchURL}NumberInputExample/pair?bare`);

  await expect(page.locator("body")).toMatchAriaSnapshot(`
    - text: Minutes
    - button "Decrease Minutes"
    - textbox "Minutes": "1440"
    - button "Increase Minutes" [disabled]
    - text: Seconds
    - button "Decrease Seconds"
    - textbox "Seconds"
    - button "Increase Seconds"
  `);

  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: "Minutes" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: "Seconds" })).toBeFocused();

  await page.getByRole("button", { name: "Increase Seconds" }).click();
  await expect(page.getByRole("textbox", { name: "Seconds" })).toHaveValue("0");
  await expect(page.getByRole("textbox", { name: "Minutes" })).toHaveValue("1440");
});

for (const { state, example } of [
  { state: "stays enabled", example: "form" },
  { state: "is disabled for the save", example: "lockedOnSave" },
])
  test(`shows the number that Enter saved when the box ${state}`, async ({ page }) => {
    await page.goto(`${workbenchURL}NumberInputExample/${example}?bare`);
    const box = page.getByRole("textbox", { name: "Minutes" });

    await box.fill("2000");
    await box.press("Enter");

    await expect(page.getByRole("status")).toHaveText("Saved 1440");
    await expect(box).toHaveValue("1440");
  });

test("a tap on a bar over the box reaches the bar", async ({ page }) => {
  await page.goto(`${workbenchURL}NumberInputExample/filled?bare`);
  const increase = page.getByRole("button", { name: "Increase Minutes" });
  await expect(increase).toBeVisible();

  await page.evaluate(() => {
    const bar = document.createElement("button");
    bar.textContent = "Settings";
    bar.style.cssText = "position: fixed; inset: 0; z-index: 1; inline-size: 100%";
    bar.addEventListener("click", () => bar.setAttribute("aria-pressed", "true"));
    document.body.prepend(bar);
  });

  const place = await increase.boundingBox();
  await page.touchscreen.tap(place!.x + place!.width / 2, place!.y + place!.height / 2);

  await expect(page.getByRole("button", { name: "Settings" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("textbox", { name: "Minutes" })).toHaveValue("25");
});
