import { expect, test, type Locator, type Page } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test.use({ hasTouch: true });

/** Gives the page a visual viewport that `keyboard` can shorten, as an on-screen keyboard does. */
const fakeKeyboard = () => {
  const viewport = new EventTarget();
  let covered = 0;

  Object.defineProperties(viewport, {
    width: { get: (): number => window.innerWidth },
    height: { get: (): number => window.innerHeight - covered },
    offsetTop: { get: (): number => 0 },
    scale: { get: (): number => 1 },
  });

  Object.defineProperty(window, "visualViewport", { get: () => viewport });
  window.addEventListener("fake-keyboard", (event) => {
    // SAFETY: only `keyboard` below dispatches this event, always with a number.
    covered = (event as CustomEvent<number>).detail;
    viewport.dispatchEvent(new Event("resize"));
  });
};

const keyboard = (page: Page, height: number) =>
  page.evaluate((detail) => {
    window.dispatchEvent(new CustomEvent("fake-keyboard", { detail }));
  }, height);

/** Whether nothing covers any row of the element and it all sits above the keyboard. */
const wholly = (locator: Locator) =>
  expect.poll(
    () =>
      locator.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const bottom = window.visualViewport?.height ?? 0;

        if (box.top < 0 || box.bottom > bottom) return false;

        for (let y = box.top + 0.5; y < box.bottom; y += 1) {
          if (!node.contains(document.elementFromPoint(box.left + 20, y))) return false;
        }

        return true;
      }),
    { message: "shows the whole element" },
  );

const portrait = { name: "a phone", size: { width: 320, height: 700 }, covered: 300 };

const landscape = { name: "a phone on its side", size: { width: 844, height: 390 }, covered: 200 };

const single = { name: "one field", path: "required", opener: "Name a shelf", field: "Shelf name" };

const multiple = {
  name: "the last of four fields",
  path: "requiredLast",
  opener: "Add a gift",
  field: "Gift",
};

/** Cover every pair of orientation, density and form length, including the tightest combination. */
const scenarios = [
  { setup: portrait, density: "standard", form: multiple },
  { setup: portrait, density: "wall", form: single },
  { setup: landscape, density: "standard", form: single },
  { setup: landscape, density: "wall", form: multiple },
];

for (const { setup, density, form } of scenarios) {
  test(`keeps ${form.name} and its error in view on ${setup.name}, ${density}`, async ({
    page,
  }) => {
    await page.setViewportSize(setup.size);
    await page.addInitScript(fakeKeyboard);
    await page.goto(`${workbenchURL}DialogExample/${form.path}?bare`);
    await page.getByRole("button", { name: form.opener }).waitFor();
    await page.evaluate((value) => {
      document.documentElement.setAttribute("data-density", value);
    }, density);
    await page.getByRole("button", { name: form.opener }).click();

    const dialog = page.getByRole("dialog");
    const field = dialog.getByRole("textbox", { name: form.field });
    const error = dialog.getByText("Write something here before saving.");
    const save = dialog.getByRole("button", { name: "Save" });

    await expect(dialog).not.toHaveAttribute("data-starting-style");
    await field.click();
    await keyboard(page, setup.covered);
    await field.fill("");
    await field.press("Enter");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await wholly(field).toBe(true);
    await wholly(error).toBe(true);

    await field.evaluate((node) => node.blur());
    await dialog.evaluate((node) => {
      for (const element of node.querySelectorAll("*")) element.scrollTop = 0;
    });
    await field.evaluate((node) => node.focus({ preventScroll: true }));
    await wholly(field).toBe(true);
    await wholly(error).toBe(true);

    await field.fill("x");
    await expect(field).not.toHaveAttribute("aria-invalid", "true");
    await field.fill("");
    await save.tap();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toBeFocused();
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await wholly(field).toBe(true);
    await wholly(error).toBe(true);

    await save.evaluate((node) => node.scrollIntoView({ block: "nearest" }));
    await wholly(save).toBe(true);
  });
}

test("keeps a confirm dialog's buttons in place on a very short screen", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 230 });
  await page.goto(`${workbenchURL}ConfirmDialogExample/long?bare`);
  await page.getByRole("button", { name: "Delete long list" }).click();

  const dialog = page.getByRole("alertdialog");

  await expect(dialog.locator(".fd-dialog-body")).toHaveCSS("overflow-y", "auto");
  await expect(dialog.locator(".fd-dialog-footer")).toBeInViewport({ ratio: 1 });
});
