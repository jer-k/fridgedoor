import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const wednesday = "Wednesday, October 14, 2026";

const thursday = "Thursday, October 15, 2026";

test("overlapping cards and their slot rail stay tappable across a narrow schedule", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${workbenchURL}OrchardTimeGrid/narrow?bare`);
  const grid = page.getByRole("region", { name: "Week calendar", exact: true });
  const schedule = grid.getByRole("region", { name: "Calendar schedule" });
  const busyDay = schedule.getByRole("group", { name: wednesday });
  const status = page.getByRole("status");
  const slot = busyDay.getByRole("button", { name: `10:30 AM, ${wednesday}` });

  await expect(grid.getByRole("button", { name: wednesday, exact: true })).toHaveAttribute(
    "aria-current",
    "date",
  );

  for (const title of ["Bike tune-up", "Dentist", "Aikido", "Garden club"]) {
    const event = busyDay.getByRole("button", { name: new RegExp(`, ${title}$`, "u") });

    expect((await event.boundingBox())?.width).toBeGreaterThanOrEqual(44);
    await event.tap();
    await expect(event).toHaveAttribute("aria-pressed", "true");
    await expect(status).toHaveText(title);
  }

  await slot.tap();
  await expect(status).toHaveText("2026-10-14T17:30:00Z");
  await slot.press("ArrowRight");
  const next = schedule.getByRole("button", { name: `10:30 AM, ${thursday}` });
  await expect(next).toBeFocused();
  await next.press("Space");
  await expect(status).toHaveText("2026-10-15T17:30:00Z");
  await expect(next).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("wall density enlarges buttons and scrolls to now within the schedule", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${workbenchURL}OrchardTimeGrid/wall?bare`);
  const grid = page.getByRole("region", { name: "Week calendar", exact: true });
  const schedule = grid.getByRole("region", { name: "Calendar schedule" });
  const scrolling = () => schedule.evaluate((node) => node.scrollTop);
  const slot = schedule.getByRole("button", { name: `10:30 AM, ${wednesday}` });

  await expect(slot).toHaveCSS("min-height", "56px");
  await expect.poll(scrolling).toBeGreaterThan(400);
  const initial = await scrolling();
  const pageScroll = await page.evaluate(() => [window.scrollX, window.scrollY]);
  await schedule.evaluate((node) => {
    node.scrollTop = 0;
  });
  await grid.getByRole("button", { name: "Scroll to now" }).tap();
  await expect.poll(scrolling).toBe(initial);
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual(pageScroll);
});
