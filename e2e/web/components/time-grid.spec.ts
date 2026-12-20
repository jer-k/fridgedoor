import { expect, test } from "@playwright/test";
import { workbenchURL } from "../../../playwright.config.ts";

const wednesday = "Wednesday, October 14, 2026";

const thursday = "Thursday, October 15, 2026";

test("reveals the entire now line on a narrow week at startup and from the far edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${workbenchURL}OrchardTimeGrid/week?bare`);
  const grid = page.getByRole("region", { name: "Week calendar", exact: true });
  const schedule = grid.getByRole("region", { name: "Calendar schedule" });
  const frame = grid.locator('[data-part="frame"]');
  const today = schedule.getByRole("group", { name: wednesday });
  const marker = today.locator('[data-part="now-line"]');

  await expect(marker).toBeInViewport({ ratio: 0.99 });
  expect(await frame.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);

  await page.addStyleTag({ content: "body { min-block-size: 125dvh; }" });
  await page.evaluate(() => window.scrollTo(0, 16));
  const pageScroll = await page.evaluate(() => [window.scrollX, window.scrollY]);
  const frameTop = await frame.evaluate((node) => node.scrollTop);
  const scheduleLeft = await schedule.evaluate((node) => node.scrollLeft);

  await frame.evaluate((node) => {
    node.scrollLeft = node.scrollWidth;
  });
  await expect(marker).not.toBeInViewport();

  await schedule.evaluate((node) => {
    node.scrollTop = 0;
  });
  await grid.getByRole("button", { name: "Scroll to now" }).tap();

  await expect(marker).toBeInViewport({ ratio: 0.99 });
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual(pageScroll);
  expect(await frame.evaluate((node) => node.scrollTop)).toBe(frameTop);
  expect(await schedule.evaluate((node) => node.scrollLeft)).toBe(scheduleLeft);
});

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

  for (const [title, minute] of [
    ["Bike tune-up", 540],
    ["Dentist", 555],
    ["Aikido", 570],
    ["Garden club", 585],
  ] as const) {
    const event = busyDay.getByRole("button", { name: new RegExp(`, ${title}$`, "u") });

    await expect(event).toHaveCSS("--fd-calendar-minute", String(minute));
    expect((await event.boundingBox())?.width).toBeGreaterThanOrEqual(44);
    await event.tap();
    await expect(event).toHaveAttribute("aria-pressed", "true");
    await expect(status).toHaveText(title);
  }

  const bike = busyDay.getByRole("button", { name: /, Bike tune-up$/u });
  const interval = bike.locator('[data-part="event-interval"]');

  await bike.hover();
  await expect(interval).toHaveCSS("border-block-start-width", "1px");
  await expect(interval).toHaveCSS("border-block-end-width", "1px");
  await expect(interval).toHaveCSS("border-inline-start-width", "0px");
  await expect(interval).toHaveCSS("border-radius", "0px");
  await bike.tap();
  await expect(bike).toHaveAttribute("aria-pressed", "true");
  await expect(interval).toHaveCSS("outline-width", "2px");

  await slot.tap();
  await expect(status).toHaveText("2026-10-14T17:30:00Z");
  await slot.focus();
  await expect(slot).toHaveAttribute("tabindex", "0");
  await page.keyboard.press("ArrowRight");
  const next = schedule.getByRole("button", { name: `10:30 AM, ${thursday}` });
  await expect(next).toBeFocused();
  await next.press("Space");
  await expect(status).toHaveText("2026-10-15T17:30:00Z");
  await expect(next).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("a compact day puts a short event label inside a full-size target", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(`${workbenchURL}OrchardTimeGrid/compact-day?bare`);

  const grid = page.getByRole("region", { name: "Day calendar", exact: true });
  const pickup = grid.getByRole("button", { name: "10:15 AM – 10:25 AM, Package pickup" });
  const call = grid.getByRole("button", { name: "10:45 AM – 11:15 AM, Call the school office" });

  const intervalHeight = (event: typeof pickup) =>
    event
      .locator('[data-part="event-interval"]')
      .evaluate((node) => node.getBoundingClientRect().height);

  expect(await intervalHeight(pickup)).toBeCloseTo(16);
  expect(await intervalHeight(call)).toBeCloseTo(48);
  expect((await pickup.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await expect(pickup.getByText("10:15 AM – 10:25 AM", { exact: true })).toBeVisible();
  await pickup.getByText("Package pickup", { exact: true }).tap();
  await expect(page.locator("output")).toHaveText("Package pickup");
});

for (const [width, height, fixture, target] of [
  [820, 1180, "compact-week", 44],
  [1920, 1080, "compact-week-wall", 56],
] as const) {
  test(`a ${width}px week groups only the crowded events and keeps their offsets`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`${workbenchURL}OrchardTimeGrid/${fixture}?bare`);

    const grid = page.getByRole("region", { name: "Week calendar", exact: true });
    const schedule = grid.getByRole("region", { name: "Calendar schedule" });
    const day = schedule.getByRole("group", { name: wednesday });
    const group = day.getByRole("button", { name: `4 events, ${wednesday}` });
    const pickup = day.getByRole("button", { name: "10:15 AM – 10:25 AM, Package pickup" });
    const status = page.locator("output");

    await expect(group.getByText("4 events", { exact: true })).toBeVisible();
    expect((await group.boundingBox())?.width).toBeGreaterThanOrEqual(target);
    expect((await group.boundingBox())?.height).toBeGreaterThanOrEqual(target);
    await expect(
      day.getByRole("button", { name: /Bike tune-up|Dentist|Garden club|Morning walk/u }),
    ).toHaveCount(0);
    await expect(pickup.getByText("Package pickup", { exact: true })).toBeVisible();
    const bars = day.locator('[data-part="grouped-interval"]');
    await expect(bars).toHaveCount(4);
    expect(
      await bars.evaluateAll((nodes) =>
        nodes.map((node) => getComputedStyle(node).getPropertyValue("--fd-calendar-minute")),
      ),
    ).toEqual(["550", "555", "560", "570"]);

    await group.tap();
    await expect(status).toHaveText("2026-10-14");
    const slot = day.getByRole("button", { name: `9:00 AM, ${wednesday}` });
    await slot.focus();
    await page.keyboard.press("ArrowDown");
    await expect(group).toBeFocused();
    await group.press("Enter");
    await expect(status).toHaveText("2026-10-14");
    await pickup.tap();
    await expect(status).toHaveText("Package pickup");

    const repeats = grid.getByRole("button", { name: "All day, Reading challenge" });
    await expect(repeats).toHaveCount(2);
    await expect(repeats.first()).toHaveCSS("margin-inline-end", "1px");
    await expect(repeats.last()).toHaveCSS("margin-inline-start", "1px");
  });
}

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
