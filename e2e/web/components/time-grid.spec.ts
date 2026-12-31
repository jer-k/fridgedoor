import { expect, test, type Locator } from "../../support/browser-test.ts";
import { workbenchURL } from "../../../playwright.config.ts";

const wednesday = "Wednesday, October 14, 2026";

const thursday = "Thursday, October 15, 2026";

async function expectEventLabel(event: Locator, title: string, start: string) {
  const titleLabel = event.getByText(title, { exact: true });
  const clock = event.getByText(new RegExp(`^${start}(?: – |$)`, "u")).filter({ visible: true });

  await expect(titleLabel).toBeVisible();
  await expect(clock).toBeVisible();
  expect(await clock.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);

  const [target, heading, time] = await Promise.all([
    event.boundingBox(),
    titleLabel.boundingBox(),
    clock.boundingBox(),
  ]);

  expect(heading!.width).toBeGreaterThanOrEqual(32);
  expect(heading!.y).toBeGreaterThanOrEqual(target!.y);
  expect(time!.y + time!.height).toBeLessThanOrEqual(target!.y + target!.height - 0.5);
}

test("keeps the hours and all three dates in view when returning to now on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${workbenchURL}OrchardTimeGrid/narrow?bare`);
  const grid = page.getByRole("region", { name: "Week calendar", exact: true });
  const schedule = grid.getByRole("region", { name: "Calendar schedule" });
  const frame = grid.locator('[data-part="frame"]');
  const today = schedule.getByRole("group", { name: wednesday });
  const marker = today.locator('[data-part="now-line"]');

  await expect(marker).toBeInViewport({ ratio: 0.99 });
  const hour = schedule.locator('[data-part="hour-label"]').filter({ hasText: /^9:00 AM$/u });
  const lastDay = grid.getByRole("button", { name: thursday, exact: true });

  await expect(hour).toBeInViewport({ ratio: 0.99 });
  await expect(lastDay).toBeInViewport({ ratio: 0.99 });
  expect(await frame.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);

  await page.addStyleTag({ content: "body { min-block-size: 125dvh; }" });
  await page.evaluate(() => window.scrollTo(0, 16));
  const pageScroll = await page.evaluate(() => [window.scrollX, window.scrollY]);
  const frameTop = await frame.evaluate((node) => node.scrollTop);
  const scheduleLeft = await schedule.evaluate((node) => node.scrollLeft);

  await schedule.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect(marker).not.toBeInViewport();
  await grid.getByRole("button", { name: "Scroll to now" }).tap();

  await expect(marker).toBeInViewport({ ratio: 0.99 });
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual(pageScroll);
  await expect(hour).toBeInViewport({ ratio: 0.99 });
  await expect(lastDay).toBeInViewport({ ratio: 0.99 });
  expect(await frame.evaluate((node) => node.scrollTop)).toBe(frameTop);
  expect(await schedule.evaluate((node) => node.scrollLeft)).toBe(scheduleLeft);
});

test("a crowded day groups events on a phone and exposes each event when widened", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${workbenchURL}OrchardTimeGrid/narrow?bare`);
  const grid = page.getByRole("region", { name: "Week calendar", exact: true });
  const schedule = grid.getByRole("region", { name: "Calendar schedule" });
  const busyDay = schedule.getByRole("group", { name: wednesday });
  const status = page.getByRole("status", { name: "Last action" });
  const slot = busyDay.getByRole("button", { name: `11:30 AM, ${wednesday}` });

  await expect(grid.getByRole("button", { name: wednesday, exact: true })).toHaveAttribute(
    "aria-current",
    "date",
  );

  const group = busyDay.getByRole("button", { name: /^4 events,/u });
  await group.tap();
  await expect(status).toHaveText("2026-10-14");
  await page.setViewportSize({ width: 1100, height: 844 });
  await expect(group).toHaveCount(0);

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
  const marker = busyDay.locator('[data-part="now-line"]');
  await expect(marker).toHaveCSS("pointer-events", "none");
  await expect(marker.locator("span")).toBeInViewport();
  const bar = await interval.boundingBox();

  const eventAboveLine = await marker.evaluate(
    (line, x) => {
      const { top, height } = line.getBoundingClientRect();

      line.style.pointerEvents = "auto";
      const front = document.elementFromPoint(x, top + height / 2);
      line.style.removeProperty("pointer-events");

      return front?.closest("button")?.getAttribute("aria-label");
    },
    bar!.x + bar!.width / 2,
  );

  expect(eventAboveLine).toContain("Bike tune-up");
  await bike.hover();
  await expect(interval).toHaveCSS("border-block-start-width", "1px");
  await expect(interval).toHaveCSS("border-block-end-width", "1px");
  await expect(interval).toHaveCSS("border-inline-start-width", "0px");
  await expect(interval).toHaveCSS("border-radius", "0px");
  await bike.tap();
  await expect(bike).toHaveAttribute("aria-pressed", "true");
  await expect(interval).toHaveCSS("outline-width", "2px");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(group).toBeVisible();
  await slot.tap();
  await expect(status).toHaveText("2026-10-14T18:30:00Z");
  await slot.focus();
  await expect(slot).toHaveAttribute("tabindex", "0");
  await page.keyboard.press("ArrowRight");
  const next = schedule.getByRole("button", { name: `11:30 AM, ${thursday}` });
  await expect(next).toBeFocused();
  await next.press("Space");
  await expect(status).toHaveText("2026-10-15T18:30:00Z");
  await expect(next).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("a 320px wall Week keeps starts, groups and all-day overflow readable", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`${workbenchURL}OrchardTimeGrid/narrow-week-wall?bare`);
  const grid = page.getByRole("region", { name: "Week calendar", exact: true });
  const day = grid.getByRole("group", { name: wednesday });
  const group = day.getByRole("button", { name: /^4 events,/u });
  const badge = group.getByText("4 events", { exact: true });
  const overflow = grid.getByRole("button", { name: /^\+1 more, Wednesday/u });

  await expect(badge).toBeVisible();
  const [column, label] = await Promise.all([day.boundingBox(), badge.boundingBox()]);
  expect(label!.x).toBeGreaterThanOrEqual(column!.x);
  expect(label!.x + label!.width).toBeLessThanOrEqual(column!.x + column!.width);

  for (const target of [badge, overflow]) {
    expect(await target.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  }

  await overflow.scrollIntoViewIfNeeded();
  await expect(overflow).toBeInViewport({ ratio: 0.98 });
  await overflow.tap();
  await expect(page.locator("output")).toHaveText("2026-10-14 · 1 more");
  await badge.tap();
  await expect(page.locator("output")).toHaveText("2026-10-14");

  for (const [title, start] of [
    ["Package pickup", "10:15 AM"],
    ["Call the school office", "10:45 AM"],
    ["Night bus", "10:15 PM"],
  ] as const) {
    await expectEventLabel(
      day.getByRole("button", { name: new RegExp(`, ${title}$`, "u") }),
      title,
      start,
    );
  }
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
  expect((await pickup.boundingBox())?.height).toBeCloseTo(48);
  const label = pickup.getByText("Package pickup", { exact: true });
  await expectEventLabel(pickup, "Package pickup", "10:15 AM");
  await expect(pickup.locator('[data-part="event-label"]')).toHaveCSS(
    "background-color",
    await grid.evaluate((node) => getComputedStyle(node).backgroundColor),
  );
  const [labelBox, nextBox] = await Promise.all([label.boundingBox(), call.boundingBox()]);
  expect(nextBox!.y - labelBox!.y - labelBox!.height).toBeGreaterThanOrEqual(2);
  await expect(pickup.getByText("10:15 AM – 10:25 AM", { exact: true })).toBeVisible();
  await label.tap();
  await expect(page.locator("output")).toHaveText("Package pickup");

  await page.setViewportSize({ width: 320, height: 720 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });

  for (const [title, start] of [
    ["Tea", "11:30 AM"],
    ["Practice", "1:00 PM"],
    ["Package pickup", "10:15 AM"],
  ] as const) {
    const event = grid.getByRole("button", { name: new RegExp(`, ${title}$`, "u") });
    await expectEventLabel(event, title, start);
    await event.tap();
    await expect(page.locator("output")).toHaveText(title);
  }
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
    const group = day.getByRole("button", { name: /^4 events\b/u });
    const pickup = day.getByRole("button", { name: "10:15 AM – 10:25 AM, Package pickup" });
    const status = page.locator("output");

    await expect(group.getByText("4 events", { exact: true })).toBeVisible();
    expect((await group.boundingBox())?.width).toBeGreaterThanOrEqual(target);
    expect((await group.boundingBox())?.height).toBeGreaterThanOrEqual(target);
    await expect(
      day.getByRole("button", { name: /Bike tune-up|Dentist|Garden club|Morning walk/u }),
    ).toHaveCount(0);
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
    await expectEventLabel(pickup, "Package pickup", "10:15 AM");

    const pickupTitle = pickup.getByText("Package pickup", { exact: true });
    const call = day.getByRole("button", { name: /, Call the school office$/u });

    const [pickupBox, titleBox, callBox] = await Promise.all([
      pickup.boundingBox(),
      pickupTitle.boundingBox(),
      call.boundingBox(),
    ]);

    expect(pickupBox!.height).toBeCloseTo(target + 4);
    expect(titleBox!.y + titleBox!.height).toBeLessThan(callBox!.y - 2);
    await pickupTitle.tap();
    await expect(status).toHaveText("Package pickup");

    for (const [title, start, duration] of [
      ["Package pickup", "10:15 AM", 10],
      ["Practice", "1:00 PM", 14],
      ["Tea", "11:30 AM", 15],
      ["Lunch", "12:00 PM", 20],
      ["Choir", "12:30 PM", 24],
      ["Call the school office", "10:45 AM", 30],
    ] as const) {
      const event = day.getByRole("button", { name: new RegExp(`, ${title}$`, "u") });

      await expectEventLabel(event, title, start);

      const interval = await event.locator('[data-part="event-interval"]').boundingBox();
      expect(interval!.height).toBeCloseTo(((target + 4) * duration) / 30, 1);
    }

    const repeats = grid.getByRole("button", { name: "All day, Reading challenge" });
    const trip = grid.getByRole("button", { name: /, Coast trip$/u });
    const firstDay = grid.getByRole("button", { name: wednesday, exact: true });
    const lastDay = grid.getByRole("button", { name: "Friday, October 16, 2026", exact: true });

    await expect(repeats).toHaveCount(2);

    const [firstRepeat, secondRepeat, span, spanStart, spanEnd] = await Promise.all([
      repeats.first().boundingBox(),
      repeats.last().boundingBox(),
      trip.boundingBox(),
      firstDay.boundingBox(),
      lastDay.boundingBox(),
    ]);

    expect(secondRepeat!.x - firstRepeat!.x - firstRepeat!.width).toBeCloseTo(2);
    expect(span!.x - spanStart!.x).toBeCloseTo(1);
    expect(spanEnd!.x + spanEnd!.width - span!.x - span!.width).toBeCloseTo(1);
  });
}

for (const [fixture, narrowWidth, wideWidth, target] of [
  ["resize-week", 390, 680, 44],
  ["resize-week-wall", 512, 820, 56],
] as const) {
  test(`resize preserves the event label in ${fixture}`, async ({ page }) => {
    await page.setViewportSize({ width: narrowWidth, height: 844 });
    await page.goto(`${workbenchURL}OrchardTimeGrid/${fixture}?bare`);

    const grid = page.getByRole("region", { name: "Week calendar", exact: true });
    const event = grid.getByRole("button", { name: /, Call the school office$/u });
    const handle = grid.locator('[data-part="resize-handle"]');

    await page.keyboard.press("Tab");
    await event.focus();
    await expect(event).toHaveCSS("outline-style", "solid");
    expect((await event.boundingBox())?.width).toBeGreaterThanOrEqual(2 * target);
    await expect(handle).toBeHidden();
    await expectEventLabel(event, "Call the school office", "10:45 AM");

    await event.press("Enter");
    await expect(event).toHaveAttribute("aria-pressed", "true");
    await expect(handle).toBeHidden();
    await expectEventLabel(event, "Call the school office", "10:45 AM");

    await page.setViewportSize({ width: wideWidth, height: 844 });
    await expect(handle).toBeVisible();
    await expectEventLabel(event, "Call the school office", "10:45 AM");

    const [handleBox, labelBox] = await Promise.all([
      handle.boundingBox(),
      event.locator('[data-part="event-label"]').boundingBox(),
    ]);

    expect(handleBox!.width).toBe(target);
    expect(labelBox!.x + labelBox!.width).toBeLessThanOrEqual(handleBox!.x);
    await page.keyboard.press("Tab");
    await expect(handle).toBeFocused();
    await expect(handle).toHaveCSS("z-index", "3");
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
