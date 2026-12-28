import { expect, test, type Page } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

const open = async (page: Page, id: string) => {
  await page.goto(`${workbenchURL}ButtonDisabledExample/${id}?bare`);

  return page.getByRole("status");
};

/** Every way a person presses a button. `force` presses one marked disabled. */
const press = async (page: Page, name: string) => {
  const button = page.getByRole("button", { name, exact: true });

  await button.click({ force: true });
  await button.tap({ force: true });
  await button.focus();
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");

  for (let repeat = 0; repeat < 5; repeat++) await page.keyboard.down("Enter");

  await page.keyboard.up("Enter");
};

test("keeps focus when a press disables it, and takes no second press", async ({ page }) => {
  const log = await open(page, "save");
  const save = page.getByRole("button", { name: "Save dinner" });

  await expect(save).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(save).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(save).toHaveAttribute("aria-disabled", "true");
  await expect(save).toBeFocused();
  await press(page, "Save dinner");
  await expect(log).toHaveText("Log: save");

  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Next" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(save).toBeFocused();
});

test("shows a full-strength focus ring on a faded look while disabled", async ({ page }) => {
  await open(page, "save");

  const save = page.getByRole("button", { name: "Save dinner" });

  const look = () =>
    save.evaluate((node) => ({
      button: getComputedStyle(node).opacity,
      ring: getComputedStyle(node).outlineStyle,
      fill: getComputedStyle(node).backgroundColor,
      label: getComputedStyle(node.querySelector("span")!).color,
    }));

  await expect(save).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(save).toBeFocused();

  const enabled = await look();

  await page.keyboard.press("Enter");
  await expect(save).toHaveAttribute("aria-disabled", "true");

  const focused = await look();

  expect(focused).toMatchObject({ button: "1", ring: "solid" });
  expect(focused.fill).not.toBe(enabled.fill);
  expect(focused.label).not.toBe(enabled.label);

  await page.keyboard.press("Tab");
  expect((await look()).button).toBe("0.5");
});

for (const form of ["plainForm", "kitForm"]) {
  test(`sends and resets nothing from a disabled button in a ${form}`, async ({ page }) => {
    const log = await open(page, form);

    await page.getByRole("textbox", { name: "Dinner" }).press("Enter");
    await press(page, "Save");
    await press(page, "Start over");
    await page.getByRole("textbox", { name: "Dinner" }).press("Enter");

    await expect(log).toHaveText("Log:");
    await expect(page.getByRole("textbox", { name: "Dinner" })).toHaveValue("Tacos");
  });
}

test("submits the same form once its button is enabled", async ({ page }) => {
  const log = await open(page, "enabledPlainForm");

  await page.getByRole("textbox", { name: "Dinner" }).press("Enter");

  await expect(log).toHaveText("Log: submit");
});

test("opens nothing from a disabled kit trigger", async ({ page }) => {
  const log = await open(page, "parts");

  for (const name of ["Dialog", "Sheet", "Menu", "Popover", "Elsewhere"]) {
    await press(page, name);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await page.getByRole("button", { name, exact: true }).hover({ force: true });
  }

  await expect(log).toHaveText("Log:");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("closes nothing from a disabled close button", async ({ page }) => {
  const dialog = page.getByRole("dialog", { name: "Closers" });

  await test.step("draw the dialog once, since WebKit pauses the first time", async () => {
    await open(page, "parts");
    await page.getByRole("button", { name: "Closers" }).click();
    await dialog.evaluate(async (popup) => {
      const frame = () => new Promise(requestAnimationFrame);

      await frame();
      await frame();
      await Promise.allSettled(popup.getAnimations().map(({ finished }) => finished));
      await frame();
      await frame();
    });
  });

  const log = await open(page, "parts");

  await page.getByRole("button", { name: "Closers" }).click();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
  await press(page, "Cancel");
  await expect(log).toHaveText("Log: open closers");
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Leave" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(log).toHaveText("Log: open closers, close");
});
