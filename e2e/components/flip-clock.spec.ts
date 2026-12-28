import { expect, test } from "../support/browser-test.ts";
import { workbenchURL } from "../../playwright.config.ts";

const midnight = Date.parse("2026-12-02T00:00:00Z");

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`the clock crosses midnight with ${reducedMotion} motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.clock.install({ time: midnight - 60_000 });
    await page.clock.pauseAt(midnight - 250);
    await page.goto(`${workbenchURL}FlipClockExample/utc?bare`);

    const clock = page.getByRole("timer", { name: /UTC time/ });
    const value = clock.locator('[data-part="value"]');
    await expect(clock).toHaveAccessibleName("UTC time, 23:59:59", { timeout: 20_000 });
    await expect(clock).toHaveAttribute("aria-live", "off");
    await expect(value).toHaveText(["2", "3", "5", "9", "5", "9"]);

    await page.clock.runFor(250);

    await expect(clock).toHaveAccessibleName("UTC time, 00:00:00");
    await expect(value).toHaveText(["0", "0", "0", "0", "0", "0"]);
    await expect(value.first()).toHaveCSS(
      "animation-name",
      reducedMotion === "reduce" ? "none" : "fd-flip-clock-in",
    );
    await expect(clock.getByRole("status")).toHaveCount(0);
  });
}
