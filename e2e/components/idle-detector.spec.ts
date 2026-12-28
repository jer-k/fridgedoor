import { expect, test } from "../support/browser-test.ts";
import { workbenchURL } from "../../playwright.config.ts";

test("wakes only from activity in a zone and preserves typing and tapping", async ({ page }) => {
  await page.clock.install({ time: new Date(0) });
  await page.clock.pauseAt(new Date(100));
  await page.goto(`${workbenchURL}IdleDetectorExample/zones?bare`);

  const status = page.getByRole("status");
  await expect(status).toHaveText("Active");
  await expect
    .poll(async () => {
      await page.clock.runFor(1500);

      return status.textContent();
    })
    .toBe("Idle");

  await page.getByRole("textbox", { name: "Outside note" }).press("x");
  await expect(page.getByRole("textbox", { name: "Outside note" })).toHaveValue("x");
  await expect(status).toHaveText("Idle");

  const scheduleNote = page.getByRole("textbox", { name: "Schedule note" });
  await scheduleNote.press("n");
  await expect(scheduleNote).toHaveValue("n");
  await expect(scheduleNote).toBeFocused();
  await expect(status).toHaveText("Active");
  await expect(page.getByText("Wake events: 1", { exact: true })).toBeVisible();

  await page.clock.runFor(1500);
  await expect(status).toHaveText("Idle");

  await page.clock.resume();
  await page.getByRole("button", { name: "Open chore note" }).tap();
  await expect(page.getByText("Chore notes opened: 1", { exact: true })).toBeVisible();
  await expect(status).toHaveText("Active");
  await expect(page.getByText("Wake events: 2", { exact: true })).toBeVisible();
});
