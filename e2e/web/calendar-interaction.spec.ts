import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { Schema } from "effect";
import { UtcValue, ZonedValue } from "../../packages/calendar/src/model-entry.ts";
import { StoredEvent } from "../../packages/domain/src/calendar.ts";
import { DeparturePreparation } from "../../packages/domain/src/departure-preparation.ts";
import { test as base } from "../support/isolated-household.ts";
import { pickOption, pickTime, timeBox } from "../support/pick-controls.ts";

const timeZone = "UTC";

const day = "2026-12-08";

const nextDay = "2026-12-09";

const title = "Pottery class";

const eventName = /, Pottery class$/u;

const decodeEvent = Schema.decodeUnknownSync(StoredEvent);

const zoned = (value: string) => ZonedValue.make({ value, timeZone });

const test = base.extend<{
  schedule: { pageUrl: string; eventUrl: string; original: typeof StoredEvent.Type };
}>({
  schedule: async ({ request, emptyHousehold }, use) => {
    const calendarId = "home";
    const uid = "pottery-class";
    const calendars = `${emptyHousehold}/api/calendars`;
    const events = `${calendars}/${calendarId}/events`;

    await expect(
      await request.post(calendars, {
        data: {
          value: { id: calendarId, name: "Home", colour: "#27634c", timeZone },
          ownerId: null,
          source: "local",
        },
      }),
    ).toBeOK();

    const created = await request.post(events, {
      data: {
        event: {
          uid,
          calendarId,
          title,
          start: zoned(`${day}T09:07:00`),
          end: zoned(`${day}T10:23:00`),
        },
        overrides: [],
      },
    });

    await expect(created).toBeOK();
    await use({
      pageUrl: `${emptyHousehold}/calendar?date=${day}`,
      eventUrl: `${events}/${uid}`,
      original: decodeEvent(await created.json()),
    });
  },
});

test.use({ timezoneId: timeZone, locale: "en-US" });

test("opens People at 320px wall density and 820px with touch and keyboard @phone", async ({
  page,
  request,
  emptyHousehold,
  schedule,
}, { project }) => {
  test.skip(project.use.viewport?.width !== 390, "This scenario sets both viewports");

  const member = { id: "ada", name: "Ada de la Cruz-Montgomery", colour: "#27634c" };
  const calendars = `${emptyHousehold}/api/calendars`;
  const ownedTitle = "Rehearsal for the community winter concert";

  await expect(await request.post(`${emptyHousehold}/api/members`, { data: member })).toBeOK();
  await expect(
    await request.post(calendars, {
      data: {
        value: { id: "music", name: "Music", colour: member.colour, timeZone },
        ownerId: member.id,
        source: "local",
      },
    }),
  ).toBeOK();

  for (const [uid, title, start, end] of [
    ["rehearsal", ownedTitle, "09:07:00", "10:23:00"],
    ["sound-check", "Sound check", "09:45:00", "10:00:00"],
  ] as const) {
    await expect(
      await request.post(`${calendars}/music/events`, {
        data: {
          event: {
            uid,
            title,
            calendarId: "music",
            start: zoned(`${day}T${start}`),
            end: zoned(`${day}T${end}`),
          },
          overrides: [],
        },
      }),
    ).toBeOK();
  }

  const views = page.getByRole("radiogroup", { name: "Calendar view", exact: true });
  const people = views.getByRole("radio", { name: "People", exact: true });
  const owned = page.getByRole("region", { name: member.name, exact: true });
  const shared = page.getByRole("region", { name: "Shared / unassigned", exact: true });
  const rehearsal = owned.getByRole("button", { name: ownedTitle });
  const pottery = shared.getByRole("button", { name: /Pottery class/u });

  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`${schedule.pageUrl}&density=wall`);
  await people.tap();
  await expect(people).toBeChecked();
  await expect(rehearsal).toHaveAccessibleName(/AM · Overlap/u);
  await expect(pottery).toBeVisible();
  expect((await rehearsal.boundingBox())?.height).toBeGreaterThanOrEqual(56);
  expect((await shared.boundingBox())?.y).toBeGreaterThan((await owned.boundingBox())!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await pottery.tap();
  const potteryDetails = page.getByRole("dialog", { name: title, exact: true });
  await expect(potteryDetails).toBeVisible();
  await potteryDetails.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(pottery).toBeFocused();

  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(`${schedule.pageUrl}&calendarView=month`);
  await views.getByRole("radio", { name: "Month", exact: true }).press("ArrowRight");
  await expect(people).toBeChecked();
  await expect(people).toBeFocused();
  await expect(rehearsal).toBeVisible();
  await expect(pottery).toBeVisible();
  expect((await shared.boundingBox())?.x).toBeGreaterThan((await owned.boundingBox())!.x);
  expect((await shared.boundingBox())?.y).toBe((await owned.boundingBox())?.y);

  await rehearsal.press("Enter");
  const rehearsalDetails = page.getByRole("dialog", { name: ownedTitle, exact: true });
  await expect(
    rehearsalDetails.getByRole("heading", { name: ownedTitle, exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(rehearsalDetails).toHaveCount(0);
  await expect(rehearsal).toBeFocused();
});

test.describe("People during the repeated hour", () => {
  test.use({ timezoneId: "America/Los_Angeles", locale: "en-US" });

  test("opens each same-name check-in by its offset and returns focus on a narrow wall", async ({
    page,
    request,
    emptyHousehold,
    schedule,
  }) => {
    const date = "2026-11-01";
    const name = "Night check-in";

    const visits = [
      ["08", "GMT-7"],
      ["09", "GMT-8"],
    ] as const;

    for (const [hour] of visits) {
      await expect(
        await request.post(`${emptyHousehold}/api/calendars/home/events`, {
          data: {
            event: {
              calendarId: "home",
              uid: `visit-${hour}`,
              title: name,
              start: UtcValue.make({ value: `${date}T${hour}:10:00Z` }),
              duration: "PT20M",
            },
            overrides: [],
          },
        }),
      ).toBeOK();
    }

    await page.setViewportSize({ width: 320, height: 740 });
    const url = new URL(schedule.pageUrl);
    url.searchParams.set("date", date);
    url.searchParams.set("density", "wall");
    url.searchParams.set("calendarView", "people");
    await page.goto(url.href);

    const entries = page.getByRole("button", { name: /Night check-in/u });
    await expect(entries).toHaveCount(2);
    await expect(page.getByText(/Overlap/u)).toHaveCount(0);

    for (const [hour, offset] of visits) {
      const button = page.getByRole("button", {
        name: `1:10 AM ${offset} – 1:30 AM ${offset} ${name} Home`,
        exact: true,
      });

      await expect(button).toBeVisible();
      expect(
        await button.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.getBoundingClientRect().right <= document.documentElement.clientWidth,
        ),
      ).toBe(true);

      if (hour === "08") await button.tap();
      else await button.press("Enter");
      const dialog = page.getByRole("dialog", { name, exact: true });
      await expect(dialog).toContainText(offset);
      await expect(dialog.getByText("1:10 AM", { exact: true })).toHaveAttribute(
        "datetime",
        `${date}T${hour}:10:00Z`,
      );
      await page.keyboard.press("Escape");
      await expect(button).toBeFocused();
    }
  });
});

async function readEvent(request: APIRequestContext, url: string) {
  const response = await request.get(url);
  await expect(response).toBeOK();

  return decodeEvent(await response.json());
}

/** Wait for the grid's opening scroll, which would move an event measured before it. */
async function openingScroll(page: Page) {
  const grid = page.getByRole("region", { name: "Calendar schedule", exact: true });

  await expect.poll(() => grid.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
}

/** Opens the schedule review from the event's details, before any new time is picked. */
async function openReview(page: Page) {
  await page.getByRole("button", { name: eventName }).press("Enter");
  await page
    .getByRole("dialog", { name: title, exact: true })
    .getByRole("button", { name: "Move or resize", exact: true })
    .press("Enter");
}

/** Turns an open review into a resize that ends at 11:40. */
async function pickResize(page: Page) {
  await pickOption(page.getByRole("combobox", { name: "Change" }), "Resize from end");
  const review = page.getByRole("dialog", { name: "Resize event", exact: true });
  await pickTime(timeBox(review, "New end time"), "11:40 AM");

  return review;
}

async function prepareResize(page: Page) {
  await openReview(page);

  return pickResize(page);
}

test("reviews a Week drag before saving and undoes the move", async ({
  page,
  request,
  schedule,
}) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto(`${schedule.pageUrl}&calendarView=week`);
  await openingScroll(page);

  const week = page.getByRole("region", { name: "Calendar week", exact: true });

  const source = week
    .getByRole("group", { name: "Tuesday, December 8, 2026", exact: true })
    .getByRole("button", { name: eventName });

  const destination = week.getByRole("group", { name: "Wednesday, December 9, 2026", exact: true });
  await source.scrollIntoViewIfNeeded();
  const origin = await source.boundingBox();
  const column = await destination.boundingBox();

  if (!origin || !column) throw new Error("Expected the event and destination column in Week");

  const y = origin.y + origin.height / 2;
  await page.mouse.move(origin.x + origin.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(column.x + column.width / 2, y, { steps: 5 });
  await page.mouse.up();

  const review = page.getByRole("dialog", { name: "Move event", exact: true });
  await expect(review.getByLabel("New start date", { exact: true })).toHaveValue("12/09/2026");
  await expect(timeBox(review, "New start time")).toHaveText("9:07 AM");
  expect(await readEvent(request, schedule.eventUrl)).toEqual(schedule.original);

  await review.getByRole("button", { name: "Save change", exact: true }).click();
  const saved = page.getByRole("dialog", { name: "Schedule saved", exact: true });
  await expect(saved).toBeVisible();
  expect((await readEvent(request, schedule.eventUrl)).value.event).toMatchObject({
    start: zoned(`${nextDay}T09:07:00`),
    end: zoned(`${nextDay}T10:23:00`),
  });

  const undo = saved.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeEnabled();
  await undo.press("Enter");
  const restored = page.getByRole("dialog", { name: "Original schedule restored", exact: true });
  await restored.getByRole("button", { name: "Done", exact: true }).click();
  expect((await readEvent(request, schedule.eventUrl)).value).toEqual(schedule.original.value);
  await expect(source).toBeVisible();
  await expect(destination.getByRole("button", { name: eventName })).toHaveCount(0);
});

test("cancels a Day resize and protects a peer's edit from Undo", async ({
  page,
  request,
  schedule,
}) => {
  const dayUrl = `${schedule.pageUrl}&calendarView=day`;
  await page.goto(dayUrl);
  const cancelled = await prepareResize(page);
  await cancelled.getByRole("button", { name: "Cancel", exact: true }).press("Enter");
  await expect(cancelled).toHaveCount(0);
  expect(await readEvent(request, schedule.eventUrl)).toEqual(schedule.original);

  const review = await prepareResize(page);
  const save = review.getByRole("button", { name: "Save change", exact: true });
  await expect(save).toBeEnabled();
  await save.press("Enter");
  const saved = page.getByRole("dialog", { name: "Schedule saved", exact: true });
  const undo = saved.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeEnabled();
  const resized = await readEvent(request, schedule.eventUrl);
  expect(resized.value.event).toMatchObject({
    start: schedule.original.value.event.start,
    end: zoned(`${day}T11:40:00`),
  });

  const peerValue = {
    ...resized.value,
    event: { ...resized.value.event, title: "Pottery class with Robin" },
  };

  await page.route(schedule.eventUrl, async (route) => {
    if (route.request().method() === "PUT")
      await expect(
        await request.put(schedule.eventUrl, {
          data: { version: resized.version, value: peerValue },
        }),
      ).toBeOK();

    await route.continue();
  });

  const [conflict] = await Promise.all([
    page.waitForResponse(
      (response) => response.url() === schedule.eventUrl && response.request().method() === "PUT",
    ),
    undo.press("Enter"),
  ]);

  expect(conflict.status()).toBe(409);
  await expect(saved.getByRole("alert")).toContainText("changed");
  await expect(undo).toBeDisabled();
  expect((await readEvent(request, schedule.eventUrl)).value).toEqual(peerValue);
});

test("distinguishes opening, cancelling and holding an event on the grid", async ({
  page,
  request,
  schedule,
  browserName,
}) => {
  const now = Date.parse(day + "T12:00:00Z");
  await page.clock.install({ time: now });
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto(schedule.pageUrl + "&calendarView=week");
  await openingScroll(page);
  const source = page.getByRole("button", { name: eventName });
  await source.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const bounds = await source.boundingBox();

  if (!bounds) throw new Error("Missing class");
  const x = bounds.x + bounds.width - 23;
  const y = bounds.y + bounds.height - 20;
  await page.mouse.click(x, y);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName(title);
  await page.keyboard.press("Escape");
  await expect(source).toBeFocused();
  await page.mouse.move(bounds.x + 14, y);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 14, y + 42, { steps: 4 });
  const status = page.getByRole("status").filter({ hasText: /Move to/u });
  await expect(status).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(status).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await source.focus();
  const handle = page.getByRole("button", { name: "Resize " + title, exact: true });
  await expect(handle).toBeVisible();
  await handle.evaluate((element) => {
    element.style.transform = "scale(0.9998)";
  });
  const end = await handle.boundingBox();

  if (!end) throw new Error("Missing resize handle");
  await page.mouse.move(end.x + 20, end.y + 20);
  await page.mouse.down();
  await page.mouse.move(end.x + 20, end.y + 55, { steps: 5 });
  await page.mouse.up();
  await expect(dialog).toHaveAccessibleName("Resize event");
  await expect(timeBox(dialog, "New end time")).toHaveText("10:45 AM");
  await dialog.getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(dialog).toHaveCount(0);

  if (browserName === "chromium") {
    const touch = await page.context().newCDPSession(page);
    const point = { x: bounds.x + 22, y: bounds.y + 32 };

    const begin = () =>
      touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });

    const move = (dx: number, dy: number) =>
      touch.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: point.x + dx, y: point.y + dy }],
      });

    const release = () =>
      touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    await begin();
    await page.clock.runFor(420);
    await expect(status).toBeVisible();
    await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await expect(status).toHaveCount(0);
    await begin();
    await page.clock.runFor(420);
    await move(bounds.width, 0);
    await expect(status).toContainText("Wednesday");
    await release();
    await expect(dialog.getByLabel("New start date", { exact: true })).toHaveValue("12/09/2026");
    await expect(timeBox(dialog, "New start time")).toHaveText("9:07 AM");
    await dialog.getByRole("button", { name: "Cancel" }).press("Enter");
    await page.clock.runFor(100);
    await expect(dialog).toHaveCount(0);
    const scroller = page.getByRole("region", { name: "Calendar schedule", exact: true });
    const top = await scroller.evaluate((el) => el.scrollTop);
    await begin();
    await move(0, -25);
    await move(0, -76);
    await release();
    await page.clock.runFor(420);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(top);
    await expect(dialog).toHaveCount(0);
    await expect(status).toHaveCount(0);
  }

  expect(await readEvent(request, schedule.eventUrl)).toEqual(schedule.original);
});

test("stops a review when event and checklist replies span a peer edit", async ({
  page,
  schedule,
  request,
}) => {
  const travel = await request.put(schedule.eventUrl + "/travel", {
    data: { eventVersion: schedule.original.version, version: null, travelMinutes: 15 },
  });

  await expect(travel).toBeOK();
  const plan = await request.get(schedule.eventUrl + "/preparation");
  await expect(plan).toBeOK();
  const checklist = Schema.decodeUnknownSync(DeparturePreparation)(await plan.json());
  expect(checklist._tag).toBe("Available");
  expect(checklist).toMatchObject({ eventVersion: schedule.original.version });

  const edit = await request.put(schedule.eventUrl, {
    data: {
      ...schedule.original,
      value: {
        ...schedule.original.value,
        event: { ...schedule.original.value.event, location: "New studio" },
      },
    },
  });

  await expect(edit).toBeOK();
  const release = Promise.withResolvers<void>();
  await page.route(schedule.eventUrl + "/preparation", async (route) => {
    await release.promise;
    await route.fulfill({ response: plan });
  });
  await page.goto(schedule.pageUrl + "&calendarView=day");
  const save = page.getByRole("button", { name: "Save change", exact: true });

  try {
    await openReview(page);
    await expect(
      page.getByRole("status").filter({ hasText: "Checking the event and checklist" }),
    ).toBeVisible();
    await expect(save).toBeDisabled();
  } finally {
    release.resolve();
  }

  const review = await pickResize(page);
  await expect(review.getByRole("alert")).toContainText("checklist changed");
  await expect(save).toBeDisabled();
  expect(await readEvent(request, schedule.eventUrl)).toEqual(decodeEvent(await edit.json()));
});

test("retains the review through rotation and a lost save reply followed by failed calendar reads", async ({
  page,
  schedule,
  request,
}) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto(schedule.pageUrl + "&calendarView=week");
  const first = await prepareResize(page);

  const days = page
    .getByRole("region", { name: "Calendar schedule", includeHidden: true })
    .first()
    .getByRole("group", { includeHidden: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(days).toHaveCount(3);
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect(days).toHaveCount(7);
  await first.getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Calendar", exact: true })).toBeFocused();
  const review = await prepareResize(page);
  const save = review.getByRole("button", { name: "Save change" });
  await expect(save).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(timeBox(review, "New end time")).toHaveText("11:40 AM");
  const calendarRead = Promise.withResolvers<void>();
  let writes = 0;
  await page.route(schedule.eventUrl, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    writes++;
    await page.route("**/api/calendars", async (read) => {
      await read.abort();
      calendarRead.resolve();
    });
    await route.abort();
  });
  await save.press("Enter");
  await calendarRead.promise;
  const notice = page.getByRole("dialog", { name: "Save unconfirmed" });
  await expect(notice.getByRole("alert")).toContainText("could not be confirmed");
  await expect(notice.getByRole("button", { name: "Save change" })).toHaveCount(0);
  await notice.getByRole("button", { name: "Close" }).press("Enter");
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Calendar", exact: true })).toBeFocused();
  expect(writes).toBe(1);
  expect(await readEvent(request, schedule.eventUrl)).toEqual(schedule.original);
});

test("returns to a live Week control after the reviewed group splits", async ({
  page,
  schedule,
  request,
}) => {
  const wide = { width: 1920, height: 1180 };
  const narrow = { width: 820, height: 1180 };
  await page.setViewportSize(wide);
  await page.goto(schedule.pageUrl + "&calendarView=week");

  const week = page.getByRole("region", {
    name: "Calendar week",
    exact: true,
    includeHidden: true,
  });

  const event = week.getByRole("button", { name: eventName });
  const handle = week.getByRole("button", { name: "Resize " + title, exact: true });
  const dialog = page.getByRole("dialog");
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  await event.focus();
  await page.keyboard.press("Tab");
  await expect(handle).toBeFocused();
  await page.setViewportSize(narrow);
  await expect(event).toBeFocused();
  await expect(handle).toBeHidden();
  await page.keyboard.press("Shift+Tab");
  await expect(week.getByRole("region", { name: "Calendar schedule" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(event).toBeFocused();
  await page.setViewportSize(wide);
  await expect(handle).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(handle).toBeFocused();
  await page.keyboard.press("Enter");
  await cancel.press("Enter");
  await expect(handle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(cancel).toBeVisible();

  await expect(
    await request.post(schedule.eventUrl.slice(0, schedule.eventUrl.lastIndexOf("/")), {
      data: {
        event: {
          ...schedule.original.value.event,
          uid: "library",
          title: "Library visit",
          start: zoned(`${day}T09:15:00`),
        },
        overrides: [],
      },
    }),
  ).toBeOK();
  await page.setViewportSize(narrow);
  await expect(
    week.getByRole("button", { name: /^2 events,/u, includeHidden: true }),
  ).toBeVisible();
  await cancel.press("Enter");
  const group = week.getByRole("button", { name: /^2 events,/u });
  await expect(group).toBeFocused();
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: /Pottery class/u }).press("Enter");
  await dialog.getByRole("button", { name: "Move or resize" }).press("Enter");
  await expect(cancel).toBeVisible();
  await page.setViewportSize(wide);
  const splitEvent = week.getByRole("button", { name: eventName, includeHidden: true });
  await expect(splitEvent).toBeVisible();

  const column = week.getByRole("group", {
    name: "Tuesday, December 8, 2026",
    includeHidden: true,
  });

  const geometry = await column.evaluate((node) => {
    const probe = node.querySelector('[data-part="lane-measure"]');

    if (!probe) throw new Error("Expected a measured Week lane");

    return { width: node.clientWidth, lane: Number.parseFloat(getComputedStyle(probe).inlineSize) };
  });

  expect(geometry.width).toBeGreaterThanOrEqual(2 * geometry.lane + 17 / 7);
  await cancel.press("Enter");
  const header = week.getByRole("button", { name: "Tuesday, December 8, 2026", exact: true });
  await expect(header).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("button", { name: /Pottery class/u })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Library visit/u })).toBeVisible();
});

test("returns to the short Week event when a peer removes the reviewed resize handle", async ({
  page,
  schedule,
  request,
}) => {
  const setEnd = async (stored: typeof StoredEvent.Type, clock: string) => {
    const changed = await request.put(schedule.eventUrl, {
      data: {
        version: stored.version,
        value: {
          ...stored.value,
          event: { ...stored.value.event, end: zoned(day + "T" + clock + ":00") },
        },
      },
    });

    await expect(changed).toBeOK();

    return decodeEvent(await changed.json());
  };

  const original = await setEnd(schedule.original, "09:52");
  const writes: string[] = [];

  page.on("request", (req) => {
    if (req.method() === "PUT") writes.push(req.url());
  });

  await page.setViewportSize({ width: 1920, height: 1180 });
  await page.goto(schedule.pageUrl + "&calendarView=week");
  const event = page.getByRole("button", { name: eventName });
  await event.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Resize " + title })).toBeFocused();
  await page.keyboard.press("Enter");
  const review = page.getByRole("dialog", { name: "Resize event" });
  await expect(timeBox(review, "New end time")).toHaveText("9:52 AM");
  await pickTime(timeBox(review, "New end time"), "10:00 AM");
  const save = review.getByRole("button", { name: "Save change" });
  await expect(save).toBeEnabled();

  const shortened = await setEnd(original, "09:17");
  await expect(review.getByRole("alert")).toContainText("changed");
  await expect(save).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Resize " + title, includeHidden: true }),
  ).toHaveCount(0);
  await review.getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(event).toBeFocused();
  await page.keyboard.press("Enter");
  const details = page.getByRole("dialog", { name: title });
  await expect(details).toContainText("9:07 AM");
  await expect(details).toContainText("9:17 AM");
  expect(writes).toEqual([]);
  expect(await readEvent(request, schedule.eventUrl)).toEqual(shortened);
});
