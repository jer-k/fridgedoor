import { asked } from "../support/discard-question.ts";
import { expect, type APIRequestContext } from "@playwright/test";
import { Schema } from "effect";
import { DateValue, ZonedValue } from "../../packages/calendar/src/model-entry.ts";
import {
  Departure,
  EventTravel,
  StoredEvent,
  type Series,
} from "../../packages/domain/src/calendar.ts";
import { weatherAttribution, type HouseholdWeather } from "../../packages/domain/src/weather.ts";
import { isolatedHousehold, test as base } from "../support/isolated-household.ts";

const timeZone = "America/Los_Angeles";

const readEvent = Schema.decodeUnknownSync(StoredEvent);

const readTravel = Schema.decodeUnknownSync(EventTravel);

const test = base.extend<{ demoHousehold: string }>({
  demoHousehold: ({ page }, use) => isolatedHousehold(page, use, { demoData: true }),
});

test.use({ timezoneId: timeZone, locale: "en-US", hasTouch: true });

async function createCalendar(
  request: APIRequestContext,
  origin: string,
  id: string,
  ownerId: string | null,
) {
  if (ownerId !== null)
    await expect(
      await request.post(`${origin}/api/members`, {
        data: { id: ownerId, name: ownerId, colour: "#27634c" },
      }),
    ).toBeOK();

  await expect(
    await request.post(`${origin}/api/calendars`, {
      data: { value: { id, name: id, colour: "#27634c", timeZone }, ownerId, source: "local" },
    }),
  ).toBeOK();

  return `${origin}/api/calendars/${encodeURIComponent(id)}/events`;
}

async function createEvent(request: APIRequestContext, events: string, data: typeof Series.Type) {
  const response = await request.post(events, { data });
  await expect(response).toBeOK();

  return readEvent(await response.json());
}

async function getTravel(request: APIRequestContext, url: string) {
  const response = await request.get(url);
  await expect(response).toBeOK();

  return readTravel(await response.json());
}

async function setTravel(request: APIRequestContext, url: string, travelMinutes: number | null) {
  const current = await getTravel(request, url);
  await expect(await request.put(url, { data: { ...current, travelMinutes } })).toBeOK();
}

const zoned = (value: string) => ZonedValue.make({ timeZone, value });

test("protects a Calendar travel draft through conflicts and retries the same series write", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const events = await createCalendar(request, emptyHousehold, "home", null);
  const title = "Swim lesson";
  const uid = "swim/lesson@example.test";
  const travelUrl = `${events}/${encodeURIComponent(uid)}/travel`;

  const stored = await createEvent(request, events, {
    event: {
      uid,
      calendarId: "home",
      title,
      start: zoned("2026-12-12T13:00:00"),
      rrule: { freq: "DAILY", count: 2 },
    },
    overrides: [],
  });

  await createEvent(request, events, {
    event: {
      uid: "all-day",
      calendarId: "home",
      title: "Holiday",
      start: DateValue.make({ value: "2026-12-12" }),
    },
    overrides: [],
  });

  const releaseSave = Promise.withResolvers<void>();
  const saving = Promise.withResolvers<void>();
  const putBodies: Array<string | null> = [];
  await page.route(travelUrl, async (route) => {
    if (route.request().method() !== "PUT") {
      await route.continue();

      return;
    }

    putBodies.push(route.request().postData());

    if (putBodies.length === 1) {
      saving.resolve();
      await releaseSave.promise;
      await setTravel(request, travelUrl, 20);
    }

    if (putBodies.length === 2 || putBodies.length === 4) {
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    } else {
      await route.continue();
    }
  });

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`${emptyHousehold}/calendar?date=2026-12-12&calendarView=agenda&density=wall`);
  const opener = page.getByRole("button", { name: /Swim lesson/u });
  await opener.press("Enter");
  const details = page.getByRole("dialog", { name: title });
  const travel = details.getByRole("region", { name: "Travel time" });
  const input = travel.getByRole("textbox", { name: "Travel minutes" });
  const save = travel.getByRole("button", { name: "Save travel time" });
  await expect(travel).toContainText("Applies to all occurrences of this event for the household.");
  await expect(details.getByRole("heading", { name: title, exact: true })).toBeFocused();
  await expect(input).toHaveAttribute("inputmode", "numeric");
  await input.fill("1.5");
  await expect(input).toHaveValue("1.5");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(save).toBeDisabled();
  const { keep } = asked(page);
  await page.keyboard.press("Escape");
  await keep.press("Enter");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("1.5");
  await input.fill("");
  await expect(input).not.toHaveAttribute("aria-invalid", "true");
  await expect(save).toBeDisabled();
  await input.fill("1441");
  await expect(save).toBeDisabled();
  await input.fill("003");
  const refresh = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();
  await page.route(
    "**/api/occurrences?*",
    async (route) => {
      held.resolve();
      await refresh.promise;
      await route.continue();
    },
    { times: 1 },
  );

  try {
    await expect(
      await request.post(`${emptyHousehold}/api/lists`, {
        data: { id: "shopping", name: "Shopping" },
      }),
    ).toBeOK();
    await held.promise;
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();
    await page.keyboard.type("5");
    await expect(input).toHaveValue("0035");
  } finally {
    refresh.resolve();
  }

  await expect(travel).toHaveAttribute("data-prevent-idle", "");
  await save.press("Enter");

  try {
    await saving.promise;
    await page.keyboard.press("Escape");
    await expect(input).toBeFocused();
    await expect(input).toHaveJSProperty("readOnly", true);
    await expect(asked(page).question).toHaveCount(0);
  } finally {
    releaseSave.resolve();
  }

  await expect(travel.getByRole("alert")).toContainText("changed");
  await expect(travel).toContainText("Saved travel time: 20 min");
  await expect(input).toHaveValue("0035");
  await expect(save).toBeDisabled();
  expect((await getTravel(request, travelUrl)).travelMinutes).toBe(20);

  await travel.getByRole("button", { name: "Use latest version" }).press("Enter");
  await expect(input).toBeFocused();
  await save.press("Enter");
  await expect(travel.getByRole("alert")).toContainText("couldn’t be confirmed");
  await expect(input).toBeFocused();
  await expect(input).toBeEnabled();
  await expect(input).toHaveJSProperty("readOnly", true);
  await expect(input).toHaveValue("0035");
  await expect(save).toBeDisabled();
  await travel.getByRole("button", { name: "Retry save" }).press("Enter");
  await expect(travel.getByRole("status")).toHaveText("Travel time saved.");
  await expect(input).toBeFocused();
  expect(putBodies[2]).toBe(putBodies[1]);
  expect(await getTravel(request, travelUrl)).toMatchObject({
    travelMinutes: 35,
    eventVersion: stored.version,
  });
  await details.getByRole("button", { name: "Close", exact: true }).press("Enter");
  await expect(opener).toBeFocused();

  await page.getByRole("button", { name: /Holiday/u }).press("Enter");
  const holiday = page.getByRole("dialog", { name: "Holiday" });
  await expect(holiday).toBeVisible();
  await expect(holiday.getByRole("region", { name: "Travel time" })).toHaveCount(0);
  await holiday.getByRole("button", { name: "Close", exact: true }).press("Enter");
  await page.getByRole("button", { name: "Next day" }).click();
  await opener.press("Enter");
  await expect(input).toHaveValue("35");
  const clear = travel.getByRole("button", { name: "Clear travel time" });
  await expect(clear).toBeEnabled();
  await clear.press("Enter");
  await expect(travel.getByRole("alert")).toContainText("couldn’t be confirmed");
  await expect(input).toBeFocused();
  await expect(input).toHaveJSProperty("readOnly", true);
  await expect(input).toHaveValue("35");
  expect((await getTravel(request, travelUrl)).travelMinutes).toBeNull();
  await travel.getByRole("button", { name: "Retry save" }).press("Enter");
  await expect(travel.getByRole("status")).toHaveText("Travel time saved.");
  expect(putBodies[4]).toBe(putBodies[3]);
  await expect(input).toHaveValue("");
  expect((await getTravel(request, travelUrl)).travelMinutes).toBeNull();
});

test("updates departures through DST, occurrence moves, member changes and wake @landscape", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const events = await createCalendar(request, emptyHousehold, "home", "Robin");
  const other = await createCalendar(request, emptyHousehold, "studio", "Jules");
  const start = zoned("2026-03-08T03:15:00");
  const recurrenceId = zoned("2026-03-09T03:15:00");

  const event = {
    uid: "lesson",
    calendarId: "home",
    title: "Music lesson",
    start,
    rrule: { freq: "DAILY" as const, count: 2 },
  };

  const stored = await createEvent(request, events, { event, overrides: [] });
  await setTravel(request, `${events}/lesson/travel`, 60);
  await createEvent(request, other, {
    event: {
      uid: "class",
      calendarId: "studio",
      title: "Art class",
      start: zoned("2026-03-08T04:00:00"),
    },
    overrides: [],
  });
  await setTravel(request, `${other}/class/travel`, 15);

  const reads = new Set<import("@playwright/test").Request>();

  page.on("request", (read) => {
    const { origin, pathname } = new URL(read.url());

    if (
      origin === emptyHousehold &&
      read.method() === "GET" &&
      pathname.startsWith("/api/") &&
      pathname !== "/api/changes"
    )
      reads.add(read);
  });
  page.on("requestfinished", (read) => reads.delete(read));
  page.on("requestfailed", (read) => reads.delete(read));

  const settleReads = () => expect.poll(() => reads.size).toBe(0);

  const now = Date.parse("2026-03-08T08:55:00Z");
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await page.goto(`${emptyHousehold}/today?density=wall`);
  const departure = page.getByText(/^Leave by /u);
  await expect(departure).toHaveText("Leave by 1:15 AM");
  await expect(page.getByRole("heading", { name: "Music lesson", exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Jules" }).tap();
  await expect(departure).toHaveText("Leave by 3:45 AM");
  await page.getByRole("radio", { name: "Robin" }).tap();
  await expect(departure).toHaveText("Leave by 1:15 AM");

  await settleReads();

  const moved = page.waitForResponse(async (response) => {
    const { origin, pathname, searchParams } = new URL(response.url());
    const members = searchParams.getAll("members");

    if (
      origin !== emptyHousehold ||
      pathname !== "/api/departures" ||
      response.request().method() !== "GET" ||
      !response.ok() ||
      members.length !== 1 ||
      members[0] !== "Robin"
    )
      return false;

    const departures = Schema.decodeUnknownSync(Schema.Array(Departure))(await response.json());

    return departures.some(
      ({ occurrence, departureInstant }) =>
        occurrence.event.calendarId === event.calendarId &&
        occurrence.uid === event.uid &&
        occurrence.event.title === "Moved music lesson" &&
        departureInstant === "2026-03-09T06:20:00Z",
    );
  });

  await expect(
    await request.put(`${events}/lesson`, {
      data: {
        version: stored.version,
        value: {
          event,
          overrides: [
            {
              recurrenceId,
              cancelled: false,
              patch: { title: "Moved music lesson", start: zoned("2026-03-09T00:20:00") },
            },
          ],
        },
      },
    }),
  ).toBeOK();

  await moved;
  await settleReads();

  const reconnected = page.waitForResponse(
    (response) => response.url() === `${emptyHousehold}/api/changes` && response.ok(),
  );

  await page.clock.fastForward(60 * 60_000);
  await expect(departure).toHaveText("Leave by 11:20 PM");
  await expect(page.getByText("Moved music lesson", { exact: true })).toBeVisible();

  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(departure).toHaveCount(0);
  await setTravel(request, `${events}/lesson/travel`, 10);
  await settleReads();
  await page.clock.fastForward((21 * 60 + 5) * 60_000);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.resume();
  await reconnected;
  await expect(departure).toHaveText("Leave by 12:10 AM");

  await setTravel(request, `${events}/lesson/travel`, null);
  await expect(departure).toHaveCount(0);
});

test("keeps the joined wall and phone readable with a departure and long weather", async ({
  page,
  request,
  demoHousehold,
}) => {
  const eventUrl = `${demoHousehold}/api/calendars/demo-family-calendar/events/demo-family-dinner`;
  const response = await request.get(eventUrl);
  await expect(response).toBeOK();

  const date = Temporal.PlainDate.from(
    readEvent(await response.json()).value.event.start.value.slice(0, 10),
  );

  const evening = date.toZonedDateTime({ timeZone, plainTime: "18:00" });
  const dateLabel = date.toString();
  await setTravel(request, `${eventUrl}/travel`, 15);
  await expect(
    await request.put(`${demoHousehold}/api/dinners/${dateLabel}`, {
      data: { version: null, dinner: { kind: "text", text: "Vegetable tacos" } },
    }),
  ).toBeOK();
  await expect(
    await request.post(`${demoHousehold}/api/countdowns`, {
      data: { id: "trip", name: "Family trip", date: date.add({ days: 3 }).toString() },
    }),
  ).toBeOK();

  await page.route(`${demoHousehold}/api/weather/settings`, (route) =>
    route.fulfill({
      json: {
        version: 1,
        unit: "fahrenheit",
        location: { latitudeTenths: 10, longitudeTenths: 10 },
        canConfigure: true,
      },
    }),
  );
  await page.route(`${demoHousehold}/api/weather`, (route) =>
    route.fulfill({
      json: {
        status: "fresh",
        version: 1,
        unit: "fahrenheit",
        temperature: -123,
        weatherCode: 99,
        attribution: { ...weatherAttribution, convertedToFahrenheit: true },
        daily: { high: 123, low: -123 },
        forecastDate: dateLabel,
        timeZone,
        fetchedAt: evening.toInstant().toString(),
      } satisfies typeof HouseholdWeather.Type,
    }),
  );

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(evening.epochMilliseconds);
  const layout = Promise.withResolvers<void>();
  await page.route(
    "**/api/displays/*/today-layout",
    async (route) => {
      await layout.promise;
      await route.continue();
    },
    { times: 1 },
  );
  await page.goto(`${demoHousehold}/today?view=by-person&density=wall`);
  const customize = page.getByRole("button", { name: "Customize Today" });
  await expect(customize).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const target = await customize.boundingBox();
  layout.resolve();
  const weather = page.getByRole("group", { name: "Weather", exact: true });
  await expect(weather).toContainText("Thunderstorms with heavy hail");
  await expect(weather).toContainText("High 123° · Low -123°");
  const attribution = weather.getByRole("link", { name: "Weather data by Open-Meteo" });
  const leaveBy = page.getByText("Leave by 6:15 PM", { exact: true });
  const dinner = page.getByRole("link", { name: /^Tonight .* Meal planner$/u });
  const countdown = page.getByRole("region", { name: "Countdown", exact: true });
  const hero = page.getByRole("heading", { name: "Family dinner", exact: true });
  const picker = page.getByRole("radio", { name: "Everyone" });
  await expect(countdown).toContainText("Family trip");
  await expect(dinner).toContainText("Vegetable tacos");
  await expect(page.getByRole("button", { name: /Kitchen timers/ })).toBeVisible();
  expect(
    await customize.boundingBox(),
    "Kitchen timers must not take over the Customize tap target",
  ).toEqual(target);

  for (const item of [weather, attribution, picker, leaveBy, dinner, countdown, hero])
    await expect(item).toBeInViewport({ ratio: 1 });

  const pending = page
    .getByRole("region", { name: "Chores" })
    .getByRole("checkbox", { checked: false });

  await expect(pending).toHaveCount(5);

  for (const chore of await pending.all()) await expect(chore).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 320, height: 700 });

  for (const item of [weather, attribution, leaveBy, dinner, countdown, hero])
    await expect(item).toBeVisible();

  for (const radio of await page.getByRole("radio").all())
    expect((await radio.boundingBox())?.height).toBeGreaterThanOrEqual(44);

  await expect(pending).toHaveCount(5);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
});
