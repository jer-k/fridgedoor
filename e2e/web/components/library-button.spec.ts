import { expect, test, type Page } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

const open = async (page: Page, id: string) => {
  await page.goto(`${workbenchURL}ButtonDisabledExample/${id}?bare`);

  return page.getByRole("status");
};

const pressDisabled = async (page: Page, name: string) => {
  const button = page.getByRole("button", { name, exact: true });

  await expect(button).toHaveJSProperty("disabled", true);
  await expect(button).not.toHaveAttribute("aria-disabled");
  await button.click({ force: true });
  await button.tap({ force: true });
  await button.dispatchEvent("click");
  await button.focus();
  await expect(button).not.toBeFocused();
};

test("skips a disabled action on Tab and ignores repeated activation", async ({ page }) => {
  const log = await open(page, "save");
  const save = page.getByRole("button", { name: "Save dinner" });
  const next = page.getByRole("button", { name: "Next" });

  await expect(save).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(save).toBeFocused();
  await page.keyboard.press("Enter");
  await pressDisabled(page, "Save dinner");
  await expect(save).toHaveCSS("opacity", "0.5");
  await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(log).toHaveText("Log: save, next");
});

test("preserves focus and blocks repeat activation while a request is pending", async ({
  page,
}) => {
  await page.goto(`${workbenchURL}ButtonExample/pending?bare`);
  const save = page.getByRole("button", { name: "Save dinner" });

  await expect(save).toHaveAttribute("aria-busy", "true");
  await expect(save).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Tab");
  await expect(save).toBeFocused();
  await expect(save).toHaveCSS("outline-style", "solid");
  await expect(save).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await expect(save).toBeFocused();
  await expect(page.getByRole("status")).toHaveText("Presses: 0");
});

for (const form of ["plainForm", "kitForm"]) {
  test(`sends and resets nothing from a disabled button in a ${form}`, async ({ page }) => {
    const log = await open(page, form);

    await page.getByRole("textbox", { name: "Dinner" }).press("Enter");
    await pressDisabled(page, "Save");
    await pressDisabled(page, "Start over");
    await page.getByRole("textbox", { name: "Dinner" }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Save" })).not.toBeFocused();
    await expect(page.getByRole("button", { name: "Start over" })).not.toBeFocused();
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
    await pressDisabled(page, name);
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

  const log = await open(page, "parts");

  await page.getByRole("button", { name: "Closers" }).click();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
  await pressDisabled(page, "Cancel");
  await expect(log).toHaveText("Log: open closers");
  await expect(dialog).toBeVisible();

  await dialog.getByRole("button", { name: "Leave" }).focus();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Leave" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(log).toHaveText("Log: open closers, close");
});
