import { expect, test } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

test("separates the wall icon from the title and keeps Dismiss reachable with enlarged text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(`${workbenchURL}ToastExample/long?bare`);
  const html = page.locator("html");
  await html.evaluate((root) => {
    root.dataset.density = "wall";
  });
  await page.getByRole("button", { name: "Long word" }).tap();

  const toast = page.getByRole("alertdialog");
  const icon = toast.getByRole("img", { name: "Error" });
  const title = toast.getByText(/^Supercalifragilistic/);
  const dismiss = toast.getByRole("button", { name: "Dismiss" });

  await expect(toast).toHaveCSS("opacity", "1");
  await page.evaluate(() => document.fonts.ready);
  const mark = await icon.boundingBox();
  const heading = await title.boundingBox();

  expect(heading!.x - mark!.x - mark!.width).toBeCloseTo(12, 1);
  expect(mark!.y).toBeGreaterThanOrEqual(heading!.y);

  await page.setViewportSize({ width: 320, height: 568 });
  await html.evaluate((root) => {
    root.dataset.density = "standard";
    root.style.fontSize = "200%";
  });
  await expect(toast).toBeInViewport({ ratio: 1 });
  const close = await dismiss.boundingBox();
  const message = await title.boundingBox();

  expect(message!.y).toBeGreaterThanOrEqual(close!.y + close!.height);

  await html.evaluate((root) => {
    root.dataset.density = "wall";
  });
  const address = toast.getByText(/^https:/);

  await expect(dismiss).toBeInViewport({ ratio: 1 });
  await expect(address).not.toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press("F6");
  await page.keyboard.press("Tab");
  await expect(toast).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("End");
  await expect(address).toBeInViewport({ ratio: 0.99 });
  await expect(dismiss).toBeInViewport({ ratio: 1 });
  await dismiss.tap();
  await expect(toast).toHaveCount(0);
});
