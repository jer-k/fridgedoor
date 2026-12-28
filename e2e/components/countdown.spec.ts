import { expect, test } from "../support/browser-test.ts";
import { workbenchURL } from "../../playwright.config.ts";

test("a deadline updates the timer silently and announces completion", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-02T18:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-02T18:00:01Z"));
  await page.goto(`${workbenchURL}CountdownExample/kitchen?bare`);

  const root = page.getByRole("region", { name: "Kitchen timer" });
  const start = root.getByRole("button", { name: "Start timer" });
  const timer = root.getByRole("timer", { name: "Kitchen timer" });
  const status = root.getByRole("status");
  const progress = root.getByRole("progressbar", { name: "Kitchen timer" });
  await expect(timer).toHaveText("—");
  await expect(timer).toHaveAttribute("aria-live", "off");

  await start.press("Enter");
  await expect(progress).toBeVisible();
  await expect(timer).toHaveText("60 s remaining");
  await page.clock.fastForward(10_000);
  await expect(timer).toHaveText("50 s remaining");
  await expect(status).toBeEmpty();

  await page.clock.fastForward(60_000);
  await expect(timer).toHaveText("0 s remaining");
  await expect(progress).toHaveAttribute("value", "1");
  await expect(status).toHaveText("Kitchen timer finished.");

  await root.getByRole("button", { name: "Clear timer" }).press("Enter");
  await expect(timer).toHaveText("—");
  await expect(progress).toHaveCount(0);
  await expect(status).toBeEmpty();
});
