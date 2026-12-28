import { expect, test } from "../support/browser-test.ts";
import { workbenchURL } from "../../playwright.config.ts";

const path = `${workbenchURL}TickerExample/inventory?bare`;

test("animates a controlled number and retargets without changing the accessible value mid-animation", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-11-02T18:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-02T18:00:01Z"));
  await page.goto(path);

  const root = page.getByRole("region", { name: "Items in stock" });
  const display = root.locator('[data-part="display"]');
  const target = root.locator('[aria-live="polite"]');
  const increase = root.getByRole("button", { name: "Increase" });
  const decrease = root.getByRole("button", { name: "Decrease" });

  await expect(display).toHaveText("1,000");
  await expect(display).toHaveAttribute("aria-hidden", "true");
  await increase.press("Enter");
  await expect(target).toHaveText("1,250");
  await expect(target).toHaveAttribute("aria-atomic", "true");
  await expect(display).toHaveAttribute("data-direction", "up");

  await page.clock.runFor(240);
  const intermediate = await display.innerText();
  expect(intermediate).toMatch(/^1,\d{3}$/);
  const number = Number(intermediate.replaceAll(",", ""));
  expect(number).toBeGreaterThan(1000);
  expect(number).toBeLessThan(1250);
  await expect(target).toHaveText("1,250");

  await decrease.press("Enter");
  await expect(display).toHaveText(intermediate);
  await expect(display).toHaveAttribute("data-direction", "down");
  await expect(target).toHaveText("1,000");
  await page.clock.runFor(900);
  await expect(display).toHaveText("1,000");
  await expect(display).not.toHaveAttribute("data-direction");
});

test("changes the visual number immediately with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(path);

  const root = page.getByRole("region", { name: "Items in stock" });
  const display = root.locator('[data-part="display"]');
  await root.getByRole("button", { name: "Decrease" }).press("Enter");
  await expect(display).toHaveText("750");
  await expect(display).not.toHaveAttribute("data-direction");
  await expect(root.locator('[aria-live="polite"]')).toHaveText("750");
});
