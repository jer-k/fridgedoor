import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

test("activates a named action with keyboard and touch", async ({ page }) => {
  await page.goto(`${workbenchURL}IconButtonExample/action?bare`);
  const add = page.getByRole("button", { name: "Add event" });
  const status = page.getByRole("status");

  await expect(add).toHaveAttribute("type", "button");
  await expect(add).not.toHaveAttribute("aria-pressed");
  await page.keyboard.press("Tab");
  await expect(add).toBeFocused();
  await expect(add).toHaveCSS("outline-style", "solid");
  await expect(add).toHaveCSS("outline-width", "3px");
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("Activations: 1");
  await page.keyboard.press("Space");
  await expect(status).toHaveText("Activations: 2");
  await add.tap();
  await expect(status).toHaveText("Activations: 3");
});

test("keeps a toggle operable in RTL with reduced motion and a touch-size floor", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${workbenchURL}IconButtonExample/toggle?bare`);
  const pin = page.getByRole("button", { name: "Pin event" });
  const html = page.locator("html");

  await html.evaluate((element) => {
    element.setAttribute("dir", "rtl");
    element.style.setProperty("--fd-orchard-target-size", "32px");
  });
  await expect(pin).toHaveCSS("direction", "rtl");
  await expect(pin).toHaveCSS("min-width", "44px");
  await expect(pin).toHaveCSS("min-height", "44px");
  await expect(pin).toHaveCSS("animation-name", "none");
  await expect(pin).toHaveCSS("transition-duration", "0s");
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  await pin.tap();
  await expect(pin).toHaveAttribute("aria-pressed", "true");

  await html.evaluate((element) => {
    element.style.setProperty("--fd-orchard-target-size", "56px");
  });
  await expect(pin).toHaveCSS("min-width", "56px");
  await expect(pin).toHaveCSS("min-height", "56px");
});

test("a disabled button cannot take focus or activate", async ({ page }) => {
  await page.goto(`${workbenchURL}IconButtonExample/disabled?bare`);
  const pin = page.getByRole("button", { name: "Pin event" });

  await expect(pin).toBeDisabled();
  await pin.evaluate((element: HTMLButtonElement) => {
    element.focus();
    element.click();
  });
  await expect(pin).not.toBeFocused();
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("status")).toHaveText("Activations: 0");
});
