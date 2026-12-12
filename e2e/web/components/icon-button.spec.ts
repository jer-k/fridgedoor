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

test.describe("pointer interaction", () => {
  test.use({ hasTouch: false });

  test("distinguishes a focused, hovered and active pressed toggle", async ({ page }) => {
    await page.goto(`${workbenchURL}IconButtonExample/toggle?bare`);
    const pin = page.getByRole("button", { name: "Pin event" });

    const colors = {
      "--fd-orchard-control-border": "rgb(76, 84, 75)",
      "--fd-orchard-surface": "rgb(248, 241, 231)",
      "--fd-orchard-accent": "rgb(23, 77, 52)",
      "--fd-orchard-on-accent": "rgb(249, 244, 229)",
      "--fd-orchard-accent-surface": "rgb(218, 230, 215)",
      "--fd-orchard-focus": "rgb(23, 79, 122)",
    };

    await page.locator("html").evaluate((element, palette) => {
      for (const [name, color] of Object.entries(palette)) {
        element.style.setProperty(name, color);
      }
    }, colors);

    await expect(pin).toHaveCSS("border-top-color", colors["--fd-orchard-control-border"]);
    await expect(pin).toHaveCSS("background-color", colors["--fd-orchard-surface"]);

    await pin.press("Space");
    await expect(pin).toHaveAttribute("aria-pressed", "true");
    await expect(pin).toHaveCSS("background-color", colors["--fd-orchard-accent"]);
    await expect(pin.locator("svg")).toHaveCSS("stroke", colors["--fd-orchard-on-accent"]);
    await expect(pin).toHaveCSS("outline-style", "solid");
    await expect(pin).toHaveCSS("outline-color", colors["--fd-orchard-focus"]);
    await expect(pin).toHaveCSS("outline-offset", "2px");

    await pin.hover();
    await expect(pin).not.toHaveCSS("background-color", colors["--fd-orchard-accent"]);
    const hoverColor = await pin.evaluate((button) => getComputedStyle(button).backgroundColor);

    await page.mouse.down();
    await expect(pin).not.toHaveCSS("background-color", hoverColor);
    await expect(pin.locator("svg")).toHaveCSS("stroke", colors["--fd-orchard-on-accent"]);
    await page.mouse.up();

    await expect(pin).toHaveAttribute("aria-pressed", "false");
    await expect(pin).toHaveCSS("background-color", colors["--fd-orchard-accent-surface"]);
  });
});

test("keeps a distinct pressed border in forced colors", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto(`${workbenchURL}IconButtonExample/toggle?bare`);
  const pin = page.getByRole("button", { name: "Pin event" });

  await expect(pin).toHaveCSS("border-top-style", "solid");
  await pin.press("Enter");
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  await expect(pin).toHaveCSS("border-top-style", "double");
  await expect(pin).toHaveCSS("border-top-width", "3px");
  await expect(pin).toHaveCSS("outline-style", "solid");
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
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  await expect(pin).toHaveCSS("border-top-style", "double");
  await expect(page.getByRole("status")).toBeEmpty();
});
