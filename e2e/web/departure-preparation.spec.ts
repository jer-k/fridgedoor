import { asked } from "../support/discard-question.ts";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { Predicate, Schema } from "effect";
import { ZonedValue } from "../../packages/calendar/src/model-entry.ts";
import { StoredEvent, type Series } from "../../packages/domain/src/calendar.ts";
import {
  DeparturePreparation,
  PreparationChoices,
  PreparationCompletion,
  PreparationLink,
  PreparationUnavailable,
  type PreparationChange,
} from "../../packages/domain/src/departure-preparation.ts";
import { OnceSchedule, type TaskDetails } from "../../packages/domain/src/tasks.ts";
import { weatherAttribution, type HouseholdWeather } from "../../packages/domain/src/weather.ts";
import { keepHouseholdChangesAlive } from "../support/household-change-clock.ts";
import { test } from "../support/isolated-household.ts";
import { pickOption } from "../support/pick-controls.ts";
import { settledSheet } from "../support/settled-sheet.ts";

const timeZone = "America/Los_Angeles";

const day = Temporal.Now.plainDateISO(timeZone).add({ days: 2 });

const date = day.toString();

const evening = day.toZonedDateTime({ timeZone, plainTime: "18:00" });

const decodeEvent = Schema.decodeUnknownSync(StoredEvent);

const decodePreparation = Schema.decodeUnknownSync(DeparturePreparation);

const decodeChoices = Schema.decodeUnknownSync(PreparationChoices);

const robin = { id: "robin", name: "Robin", colour: "#27634c" };

const jules = { id: "jules", name: "Jules", colour: "#6961bd" };

const event = (uid: string, title: string, start: string) => ({
  uid,
  calendarId: "home",
  title,
  start: ZonedValue.make({ timeZone, value: `${date}T${start}` }),
});

const appointment = event("swim/lesson@example.test", "Swim lesson", "18:30:00");

const task = { id: "bag", title: "Pack swim bag" };

const another = { id: "towels", title: "Pack towels" };

test.use({ timezoneId: timeZone, locale: "en-US", hasTouch: true });

async function addEvent(
  request: APIRequestContext,
  origin: string,
  event: typeof Series.Type.event,
  travelMinutes: number | null,
) {
  const events = `${origin}/api/calendars/home/events`;
  const created = await request.post(events, { data: { event, overrides: [] } });
  await expect(created).toBeOK();
  const stored = decodeEvent(await created.json());
  const url = `${events}/${encodeURIComponent(event.uid)}`;

  if (travelMinutes !== null)
    await expect(
      await request.put(`${url}/travel`, {
        data: { eventVersion: stored.version, version: null, travelMinutes },
      }),
    ).toBeOK();

  return url;
}

async function seed(request: APIRequestContext, origin: string, taskCount: number) {
  for (const data of [robin, jules])
    await expect(await request.post(`${origin}/api/members`, { data })).toBeOK();

  await expect(
    await request.post(`${origin}/api/calendars`, {
      data: {
        value: { id: "home", name: "Home", colour: "#27634c", timeZone },
        ownerId: robin.id,
        source: "local",
      },
    }),
  ).toBeOK();

  const tasks = [
    task,
    another,
    ...Array.from({ length: taskCount - 2 }, (_, index) => ({
      id: `chore-${index}`,
      title: `Chore ${index + 1}`,
    })),
  ];

  for (const [position, entry] of tasks.entries()) {
    const data = {
      ...entry,
      assignees: [robin.id],
      completion: "each",
      partsOfDay: [],
      position,
      schedule: OnceSchedule.make({}),
    } satisfies TaskDetails & { readonly id: string };

    await expect(await request.post(`${origin}/api/tasks`, { data })).toBeOK();
  }

  return addEvent(request, origin, appointment, 15);
}

async function link(request: APIRequestContext, preparation: string, taskId: string) {
  const response = await request.get(`${preparation}/choices`, { params: { timeZone } });
  await expect(response).toBeOK();
  const choices = decodeChoices(await response.json());

  if (!Predicate.isTagged(choices, "Available"))
    throw new Error("Expected available preparation choices");

  const chosen = choices.choices.find(({ target }) => target.taskId === taskId);

  if (chosen === undefined) throw new Error(`Missing choice for ${taskId}`);

  const { eventVersion, travelVersion, version } = choices;

  const data: typeof PreparationChange.Type = {
    eventVersion,
    travelVersion,
    version,
    change: PreparationLink.make({ target: chosen.target, timeZone }),
  };

  await expect(await request.put(preparation, { data })).toBeOK();
}

async function visibility(page: Page, value: "hidden" | "visible") {
  await page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, value);
}

test("protects a preparation selection through a conflict and retries an uncertain link exactly", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await seed(request, emptyHousehold, 3);
  const prepUrl = `${url}/preparation`;

  const sameTitle = {
    id: "second-bag",
    title: task.title,
    assignees: [jules.id],
    completion: "each",
    partsOfDay: [],
    position: 3,
    schedule: OnceSchedule.make({}),
  } satisfies TaskDetails & { readonly id: string };

  await expect(await request.post(`${emptyHousehold}/api/tasks`, { data: sameTitle })).toBeOK();

  const recurrence = await addEvent(
    request,
    emptyHousehold,
    { ...event("practice", "Soccer practice", "19:00:00"), rrule: { freq: "DAILY", count: 2 } },
    20,
  );

  const puts: Array<string | null> = [];

  await page.route(prepUrl, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();

    puts.push(route.request().postData());

    if (puts.length === 1) await link(request, prepUrl, another.id);

    if (puts.length === 2) {
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    } else {
      await route.continue();
    }
  });

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`${emptyHousehold}/calendar?date=${date}&calendarView=agenda`);
  const opener = page.getByRole("button", { name: /Swim lesson/u });
  await opener.press("Enter");
  const dialog = page.getByRole("dialog", { name: appointment.title });
  const region = dialog.getByRole("region", { name: "Departure preparation" });
  const travel = dialog.getByRole("textbox", { name: "Travel minutes" });
  const choice = region.getByRole("combobox", { name: "Personal chore" });
  const save = region.getByRole("button", { name: "Link chore" });
  await travel.fill("35");
  await expect(save).not.toHaveAttribute("aria-describedby");
  await pickOption(choice, "Pack swim bag · Jules");
  await expect(save).toHaveAccessibleDescription("Pack swim bag · Jules");
  await pickOption(choice, "Pack swim bag · Robin");
  await expect(save).toHaveAccessibleDescription("Pack swim bag · Robin");
  const selectedBox = await choice.boundingBox();
  expect(selectedBox?.height).toBeGreaterThanOrEqual(44);
  expect(selectedBox?.width).toBe((await travel.boundingBox())?.width);
  const chosen = "Pack swim bag · Robin";
  await save.press("Enter");
  await expect(region.getByRole("alert")).toContainText("changed");
  await expect(choice).toHaveText(chosen);
  expect((await choice.boundingBox())?.width).toBe(selectedBox?.width);
  await expect(travel).toHaveValue("35");
  await expect(region.getByText(another.title, { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(save).not.toHaveAttribute("aria-describedby");

  await region.getByRole("button", { name: "Review latest preparation" }).tap();
  await expect(choice).toHaveText(chosen);
  await expect(save).toHaveAccessibleDescription("Pack swim bag · Robin");
  await save.press("Enter");
  await expect(region.getByRole("alert")).toContainText("couldn’t be confirmed");
  const { question: closeQuestion, keep: keepRetrying } = asked(page, "close");
  await page.keyboard.press("Escape");
  await expect(closeQuestion).toContainText("Your changes may already be saved");
  await keepRetrying.tap();
  await region.getByRole("button", { name: "Retry preparation change" }).tap();
  await expect(region.getByRole("alert")).toHaveCount(0);
  await expect(region.getByText(task.title, { exact: true })).toBeVisible();
  expect(puts[2]).toBe(puts[1]);

  const { question, keep, discard } = asked(page);

  await pickOption(choice, "Chore 1 · Robin");
  const draft = "Chore 1 · Robin";
  const complete = region.getByRole("checkbox", { name: "Pack swim bag, Robin", checked: false });
  await expect(complete).toBeEnabled();
  await complete.focus();
  await complete.evaluate((node) => node.scrollIntoView({ block: "end" }));
  const beforeTick = await complete.boundingBox();
  await complete.press("Space");
  const undo = region.getByRole("checkbox", { name: "Pack swim bag, Robin", checked: true });
  await expect(undo).toBeEnabled();
  expect(await undo.boundingBox()).toEqual(beforeTick);
  await expect(travel).toHaveValue("35");
  await expect(choice).toHaveText(draft);

  if (beforeTick === null) throw new Error("Missing preparation checkbox");

  await page.touchscreen.tap(
    beforeTick.x + beforeTick.width / 2,
    beforeTick.y + beforeTick.height / 2,
  );
  await expect(complete).toBeEnabled();
  expect(await complete.boundingBox()).toEqual(beforeTick);
  await expect(choice).toHaveText(draft);

  await region.getByRole("button", { name: "Unlink Pack swim bag · Robin" }).tap();
  await expect(region.getByText(task.title, { exact: true })).toHaveCount(0);
  await expect(travel).toHaveValue("35");

  const warning =
    "Changing or clearing travel time removes preparation links. The chores stay in Tasks.";

  const travelRegion = dialog.getByRole("region", { name: "Travel time", exact: true });
  await expect(travelRegion.getByText(warning, { exact: true })).toBeVisible();

  await expect(travel).toHaveAccessibleDescription(/whole number/u);
  await expect(travel).toHaveAccessibleDescription(/removes preparation links/u);

  for (const name of ["Save travel time", "Clear travel time"])
    await expect(travelRegion.getByRole("button", { name })).toHaveAccessibleDescription(warning);

  const state = await request.get(prepUrl);
  await expect(state).toBeOK();
  expect(decodePreparation(await state.json())).toMatchObject({
    items: [{ title: another.title, status: "pending" }],
  });
  await expect(await request.get(`${emptyHousehold}/api/tasks/${task.id}`)).toBeOK();

  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await close.press("Enter");
  await expect(keep).toBeFocused();
  await keep.press("Enter");
  await expect(question).toHaveCount(0);
  await expect(close).toBeFocused();
  await expect(choice).toHaveText(draft);
  await expect(travel).toHaveValue("35");
  await dialog.getByRole("button", { name: "Edit event" }).press("Enter");
  const editor = page.getByRole("dialog", { name: "Edit event" });
  await settledSheet(editor);
  await expect(page.getByRole("textbox", { name: "Travel minutes" })).toBeHidden();
  await expect(page.getByRole("combobox", { name: "Personal chore" })).toBeHidden();
  await editor.getByRole("button", { name: "Cancel" }).tap();
  await expect(editor).toBeHidden();
  await expect(choice).toHaveText(draft);
  await expect(travel).toHaveValue("35");
  await travel.focus();
  await page.keyboard.press("Escape");
  await discard.tap();
  await expect(opener).toBeFocused();
  expect(puts).toHaveLength(4);
  await page.getByRole("button", { name: /Soccer practice/u }).tap();
  await expect(page.getByRole("region", { name: "Departure preparation" })).toContainText(
    "Preparation is available for one-time events.",
  );
  await expect(page.getByRole("textbox", { name: "Travel minutes" })).toHaveValue("20");
  const unsupported = await request.get(`${recurrence}/preparation`);
  await expect(unsupported).toBeOK();
  expect(await unsupported.json()).toEqual(PreparationUnavailable.make({ reason: "recurring" }));
});

test("shows live preparation and keeps the wall layout through countdown rollover and wake", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await seed(request, emptyHousehold, 5);
  await link(request, `${url}/preparation`, task.id);
  await addEvent(
    request,
    emptyHousehold,
    { ...event("practice", "Soccer practice", "19:00:00"), rrule: { freq: "DAILY", count: 2 } },
    30,
  );

  await expect(
    await request.put(`${emptyHousehold}/api/dinners/${date}`, {
      data: { version: null, dinner: { kind: "text", text: "Vegetable tacos" } },
    }),
  ).toBeOK();
  await expect(
    await request.post(`${emptyHousehold}/api/countdowns`, {
      data: { id: "trip", name: "Family trip", date: day.add({ days: 3 }).toString() },
    }),
  ).toBeOK();
  await expect(
    await request.post(`${emptyHousehold}/api/kitchen-timers`, {
      data: { id: "dinner-timer", name: "Warm tortillas for family dinner", durationMs: 600_000 },
    }),
  ).toBeOK();
  await page.route(`${emptyHousehold}/api/weather/settings`, (route) =>
    route.fulfill({
      json: {
        version: 1,
        unit: "fahrenheit",
        location: { latitudeTenths: 10, longitudeTenths: 10 },
        canConfigure: true,
      },
    }),
  );
  await page.route(`${emptyHousehold}/api/weather`, (route) =>
    route.fulfill({
      json: {
        status: "fresh",
        version: 1,
        unit: "fahrenheit",
        temperature: -123,
        weatherCode: 99,
        attribution: { ...weatherAttribution, convertedToFahrenheit: true },
        daily: { high: 123, low: -123 },
        forecastDate: date,
        timeZone,
        fetchedAt: evening.toInstant().toString(),
      } satisfies typeof HouseholdWeather.Type,
    }),
  );

  const readPaths: Array<string> = [];
  page.on("request", (request) => readPaths.push(new URL(request.url()).pathname));

  await page.clock.install({ time: evening.epochMilliseconds - 1000 });
  await page.clock.pauseAt(evening.epochMilliseconds);
  await keepHouseholdChangesAlive(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${emptyHousehold}/today?view=by-person&density=wall`);
  const prep = page.getByRole("button", { name: "Prep: 0/1 done", exact: true });
  const leave = page.getByText(/^Leave by /u);
  const relative = page.getByText("in 15 min", { exact: true });
  const weather = page.getByRole("group", { name: "Weather", exact: true });
  const dinner = page.getByRole("link", { name: /^Tonight .* Meal planner$/u });
  const countdown = page.getByRole("region", { name: "Countdown", exact: true });
  const chores = page.getByRole("region", { name: "Chores" });

  const timers = page.getByRole("list", { name: "Timer summary" });
  await expect(timers).toContainText("Warm tortillas for family dinner");
  await expect(leave).toHaveText("Leave by 6:15 PM");
  await expect(countdown).toContainText("Family trip");
  await expect(dinner).toContainText("Vegetable tacos");
  await expect(weather).toContainText("Thunderstorms with heavy hail");
  await expect(weather).toContainText("High 123° · Low -123°");

  const pending = chores.getByRole("checkbox", { checked: false });
  await expect(pending).toHaveCount(5);

  for (const item of [
    weather,
    leave,
    relative,
    prep,
    dinner,
    countdown,
    timers,
    ...(await pending.all()),
  ])
    await expect(item).toBeInViewport({ ratio: 1 });

  const expectDepartureAligned = async () => {
    const heading = dinner.getByRole("heading", { name: "Tonight" });
    expect((await leave.boundingBox())?.x).toBe((await heading.boundingBox())!.x);
  };

  await expectDepartureAligned();
  await page.setViewportSize({ width: 320, height: 700 });
  await expectDepartureAligned();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
  expect((await timers.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect((await prep.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await prep.tap();
  await page.clock.runFor(34);

  const dialog = page.getByRole("dialog", { name: "Departure preparation" });
  const details = dialog.getByRole("listitem");
  await expect(details).toContainText("Pack swim bag");
  const slot = details.getByRole("checkbox", { name: "Pack swim bag, Robin" });
  await expect(slot).toBeEnabled();
  await expect(slot).not.toBeChecked();
  await expect(dialog.getByRole("link", { name: "Open Tasks" })).toHaveAttribute(
    "href",
    "/tasks?view=by-person&density=wall",
  );
  const completions = `${emptyHousehold}/api/task-completions`;
  const target = { taskId: task.id, occurrenceKey: "once", memberId: robin.id };
  await expect(
    await request.put(completions, {
      params: { timeZone },
      data: { ...target, partOfDay: null, status: "done" },
    }),
  ).toBeOK();
  await expect(slot).toBeChecked();
  await expect(
    await request.put(completions, {
      params: { timeZone },
      data: { ...target, partOfDay: null, status: "skipped" },
    }),
  ).toBeOK();
  await expect(slot).toBeDisabled();
  await expect(slot).toHaveAccessibleDescription("Skipped");
  await expect(slot.getByText("Skipped")).toBeVisible();
  await expect(details.getByRole("button")).toHaveCount(0);
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await close.press("Enter");
  await page.clock.runFor(34);
  const skipped = page.getByRole("button", { name: "Prep: 0/1 done · 1 skipped", exact: true });
  await expect(skipped).toBeFocused();
  await skipped.press("Enter");
  await page.clock.runFor(34);
  await expect(slot).toBeDisabled();
  await expect(slot).toHaveAccessibleDescription("Skipped");
  await expect(slot.getByText("Skipped")).toBeVisible();
  await expect(
    await request.delete(completions, {
      params: { timeZone, ...target },
    }),
  ).toBeOK();
  await expect(slot).toBeEnabled();
  await expect(slot).not.toBeChecked();
  await close.press("Enter");
  await page.clock.runFor(34);
  await expect(prep).toBeFocused();

  await page.getByRole("radio", { name: "Jules" }).tap();
  await expect(leave).toHaveCount(0);
  await expect(prep).toHaveCount(0);
  await page.getByRole("radio", { name: "Robin" }).tap();
  await expect(prep).toBeVisible();

  const callsBeforeTick = readPaths.filter(
    (name) => name === "/api/departures" || name === "/api/departure-preparation",
  ).length;

  await page.clock.runFor(60_000);
  await expect(page.getByText("in 14 min", { exact: true })).toBeVisible();
  expect(
    readPaths.filter((name) => name === "/api/departures" || name === "/api/departure-preparation"),
  ).toHaveLength(callsBeforeTick);
  await page.clock.fastForward(14 * 60_000);
  await expect(leave).toHaveText("Leave by 6:30 PM");
  await expect(relative).toBeVisible();
  await expect(prep).toHaveCount(0);

  await visibility(page, "hidden");
  await expect(leave).toHaveCount(0);
  await page.clock.fastForward(5 * 60_000);
  await visibility(page, "visible");
  await expect(leave).toHaveText("Leave by 6:30 PM");
  await expect(page.getByText("in 10 min", { exact: true })).toBeVisible();
});

test("checks off and undoes a linked slot after a stale change and an exact retry @chromium-tablet", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await seed(request, emptyHousehold, 2);
  const prepUrl = `${url}/preparation`;
  await link(request, prepUrl, task.id);
  const initial = decodePreparation(await (await request.get(prepUrl)).json());

  if (!Predicate.isTagged(initial, "Available") || initial.items[0] === undefined)
    throw new Error("Expected the linked chore");

  const [item] = initial.items;
  const putUrl = `${prepUrl}/${encodeURIComponent(item.linkId)}/completion`;
  const completions = `${emptyHousehold}/api/task-completions`;
  const target = { taskId: task.id, occurrenceKey: "once", memberId: robin.id };
  const recognition = `${emptyHousehold}/api/task-recognition`;
  const writes: Array<string | null> = [];
  const firstWrite = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  await page.route(putUrl, async (route) => {
    writes.push(route.request().postData());

    if (writes.length === 1) {
      firstWrite.resolve();
      await release.promise;
      const stale = await route.fetch();
      expect(stale.status()).toBe(409);
      await route.fulfill({ response: stale });
    } else if (writes.length === 2) {
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    } else {
      await route.continue();
    }
  });

  await page.setViewportSize({ width: 320, height: 700 });
  await page.clock.install({ time: evening.epochMilliseconds - 1000 });
  await page.clock.pauseAt(evening.epochMilliseconds);
  const ready = page.waitForResponse(`${emptyHousehold}/api/changes`);
  await page.goto(`${emptyHousehold}/today?view=by-person&density=wall`);
  await ready;

  const prep = page.getByRole("button", { name: "Prep: 0/1 done", exact: true });
  await prep.tap();
  await page.clock.runFor(120);
  const dialog = page.getByRole("dialog", { name: "Departure preparation" });
  await settledSheet(dialog);
  const row = dialog.getByRole("listitem");
  const complete = row.getByRole("checkbox", { name: "Pack swim bag, Robin", checked: false });
  const undo = row.getByRole("checkbox", { name: "Pack swim bag, Robin", checked: true });

  try {
    expect((await complete.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    const beforeTick = await complete.boundingBox();
    await complete.press("Space");
    await firstWrite.promise;
    await expect(complete).toBeDisabled();
    expect(await complete.boundingBox()).toEqual(beforeTick);
    await complete.dispatchEvent("click");
    await expect(complete).toHaveAccessibleDescription("Saving…");
    await expect(
      await request.put(completions, {
        params: { timeZone },
        data: { ...target, partOfDay: null, status: "done" },
      }),
    ).toBeOK();
    await expect(undo).toBeChecked();
    await expect(undo).toBeDisabled();
    expect(await undo.boundingBox()).toEqual(beforeTick);
    await expect(await request.delete(completions, { params: { ...target, timeZone } })).toBeOK();
    await expect(complete).not.toBeChecked();
    expect(writes).toHaveLength(1);
  } finally {
    release.resolve();
  }

  await expect(dialog.getByRole("alert")).toContainText("Preparation changed");
  await expect(complete).toBeEnabled();
  await expect(complete).not.toHaveAttribute("aria-busy", "true");
  expect(writes).toHaveLength(1);

  await complete.tap();
  await expect(dialog.getByRole("alert")).toContainText("couldn’t be confirmed");
  await expect(undo).toBeChecked();
  await expect(undo).toBeDisabled();
  const completedPrep = page.getByRole("button", { name: "Prep: 1/1 done" });
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await close.press("Enter");
  await page.clock.runFor(34);
  await expect(completedPrep).toBeFocused();
  await completedPrep.tap();
  await page.clock.runFor(120);
  await settledSheet(dialog);
  await expect(dialog.getByRole("alert")).toContainText("couldn’t be confirmed");

  const decodeWrite = Schema.decodeUnknownSync(Schema.fromJsonString(PreparationCompletion));
  const stale = decodeWrite(writes[0]);
  const fresh = decodeWrite(writes[1]);
  expect(stale).toMatchObject({
    eventVersion: initial.eventVersion,
    travelVersion: initial.travelVersion,
    target: item.target,
    observed: { status: "pending", slotVersion: item.slotVersion },
    status: "done",
    timeZone,
  });
  expect(fresh.observed.slotVersion).not.toBe(stale.observed.slotVersion);
  expect(fresh.operationId).not.toBe(stale.operationId);

  await dialog.getByRole("button", { name: "Retry completion change" }).tap();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(undo).toBeEnabled();
  expect(writes[2]).toBe(writes[1]);
  const review = await request.get(recognition, { params: { taskId: task.id } });
  await expect(review).toBeOK();
  expect(await review.json()).toMatchObject([target]);

  await undo.press("Space");
  await expect(complete).toBeEnabled();
  await expect(complete).not.toHaveAttribute("aria-busy", "true");
  const undone = decodeWrite(writes[3]);
  expect(undone).toMatchObject({
    target: item.target,
    observed: { status: "done" },
    status: "pending",
  });
  expect(undone.operationId).not.toBe(fresh.operationId);
  const afterUndo = await request.get(recognition, { params: { taskId: task.id } });
  await expect(afterUndo).toBeOK();
  expect(await afterUndo.json()).toEqual([]);
  await close.press("Enter");
  await page.clock.runFor(34);
  await expect(prep).toBeFocused();
  await expect(
    page.getByRole("region", { name: "Chores" }).getByRole("checkbox", { name: task.title }),
  ).not.toBeChecked();
});

test("hides the old checklist during a delayed refresh after a same-time rename", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await seed(request, emptyHousehold, 1);
  const prepUrl = `${url}/preparation`;
  await link(request, prepUrl, task.id);
  const original = decodeEvent(await (await request.get(url)).json());
  await page.clock.install({ time: evening.epochMilliseconds - 1000 });
  await page.clock.pauseAt(evening.epochMilliseconds);
  const ready = page.waitForResponse(`${emptyHousehold}/api/changes`);
  await page.goto(`${emptyHousehold}/today`);
  await ready;
  const departure = page.getByRole("group", { name: "Next departure", exact: true });
  const prep = departure.getByRole("button", { name: "Prep: 0/1 done", exact: true });
  await expect(departure).toContainText(appointment.title);
  await expect(prep).toBeVisible();
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const catalog = `${emptyHousehold}/api/departure-preparation?*`;

  await page.route(catalog, async (route) => {
    held.resolve();
    await release.promise;
    await route.continue();
  });

  try {
    await expect(
      await request.put(url, {
        data: {
          version: original.version,
          value: { ...original.value, event: { ...original.value.event, title: "Soccer" } },
        },
      }),
    ).toBeOK();
    await held.promise;
    await expect(departure).toContainText("Soccer");
    await expect(departure).toContainText("Leave by 6:15 PM");
    await expect(prep).toHaveCount(0);
    const refreshed = page.waitForResponse(catalog);
    release.resolve();
    expect(await (await refreshed).json()).toEqual([]);
  } finally {
    release.resolve();
  }

  await link(request, prepUrl, task.id);
  await expect(prep).toBeVisible();
});

for (const result of ["lost", "confirmed"] as const) {
  test(`a stalled task refresh does not hide a ${result} preparation reply @chromium-tablet`, async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const url = await seed(request, emptyHousehold, 1);
    await link(request, `${url}/preparation`, task.id);
    await page.clock.install({ time: evening.epochMilliseconds - 1000 });
    await page.clock.pauseAt(evening.epochMilliseconds);
    const ready = page.waitForResponse(`${emptyHousehold}/api/changes`);
    await page.goto(`${emptyHousehold}/today`);
    await ready;
    await page.getByRole("button", { name: "Prep: 0/1 done" }).tap();
    await page.clock.runFor(120);
    const dialog = page.getByRole("dialog", { name: "Departure preparation" });
    await settledSheet(dialog);
    const complete = dialog.getByRole("checkbox", { name: "Pack swim bag, Robin", checked: false });
    await expect(complete).toBeEnabled();
    const held = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let writes = 0;

    const completion = `${url}/preparation/*/completion`;

    await page.route(completion, async (route) => {
      writes++;

      if (result === "confirmed") await route.continue();
      else await route.abort();
    });

    await page.route(`${emptyHousehold}/api/task-occurrences?*`, async (route) => {
      if (writes > 0) {
        held.resolve();
        await release.promise;
      }

      await route.continue();
    });

    try {
      const refreshed = page.waitForEvent(
        "requestfinished",
        (read) =>
          writes === 1 &&
          read.method() === "GET" &&
          read.url().startsWith(`${emptyHousehold}/api/departure-preparation?`),
      );

      const reply = result === "confirmed" ? page.waitForResponse(completion) : undefined;
      const undo = dialog.getByRole("checkbox", { name: "Pack swim bag, Robin", checked: true });
      const saving = dialog.getByText("Saving chore status…", { exact: true });

      await complete.tap();
      await held.promise;
      await expect(saving).toBeVisible();

      if (reply) {
        const response = await reply;
        expect(response.request().method()).toBe("PUT");
        expect(response.status()).toBe(200);
        expect(await response.json()).toMatchObject({ status: "done" });
        await expect(undo).toBeDisabled();
      } else {
        await expect(complete).toBeDisabled();
      }

      const response = await (await refreshed).response();
      expect(response?.ok()).toBe(true);
      expect(await response?.json()).toMatchObject([
        { items: [{ status: result === "confirmed" ? "done" : "pending" }] },
      ]);
      await expect(dialog.getByRole("list")).toHaveAttribute("aria-busy", "false");
      await page.clock.runFor(5_000);
      await expect(saving).toHaveCount(0);

      if (result === "confirmed") {
        await expect(dialog.getByRole("alert")).toHaveCount(0);
        await expect(undo).toBeChecked();
        await expect(undo).toBeEnabled();
        await expect(complete).toHaveCount(0);
      } else {
        await expect(dialog.getByRole("alert")).toContainText("couldn’t be confirmed");
        await expect(dialog.getByRole("button", { name: "Retry completion change" })).toBeEnabled();
      }

      expect(writes).toBe(1);
    } finally {
      release.resolve();
    }
  });
}

for (const surface of ["Today", "Calendar"] as const) {
  test(`${surface} keeps the exact completion retry when the preparation refresh times out @chromium-tablet`, async ({
    page,
    request,
    emptyHousehold,
  }) => {
    const url = await seed(request, emptyHousehold, 1);
    const prepUrl = `${url}/preparation`;
    await link(request, prepUrl, task.id);
    await page.clock.install({ time: evening.epochMilliseconds - 1000 });
    await page.clock.pauseAt(evening.epochMilliseconds);
    const ready = page.waitForResponse(`${emptyHousehold}/api/changes`);
    const today = surface === "Today";
    const path = today ? "/today" : `/calendar?date=${date}&calendarView=agenda`;
    await page.goto(emptyHousehold + path);
    await ready;
    await page.getByRole("button", { name: today ? "Prep: 0/1 done" : /Swim lesson/u }).tap();
    await page.clock.runFor(120);
    const panel = page.getByRole(today ? "dialog" : "region", { name: "Departure preparation" });

    if (today) await settledSheet(panel);
    const complete = panel.getByRole("checkbox", { name: "Pack swim bag, Robin", checked: false });
    await expect(complete).toBeEnabled();

    const held = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const writes: Array<string | null> = [];
    const completion = `${prepUrl}/*/completion`;
    const read = today ? `${emptyHousehold}/api/departure-preparation?*` : prepUrl;

    await page.route(read, async (route) => {
      if (writes.length === 1) {
        held.resolve();
        await release.promise;
      }

      await route.continue();
    });
    await page.route(completion, async (route) => {
      writes.push(route.request().postData());

      if (writes.length === 1) {
        await expect(await route.fetch()).toBeOK();
        await route.abort();
      } else await route.continue();
    });

    try {
      const departures = today
        ? page.waitForResponse(`${emptyHousehold}/api/departures?*`)
        : undefined;

      const lost = page.waitForEvent("requestfailed", (request) =>
        request.url().endsWith("/completion"),
      );

      await complete.tap();
      await lost;
      await held.promise;

      if (departures)
        expect(await (await departures).json()).toMatchObject([
          { occurrence: { uid: appointment.uid } },
        ]);

      await expect(panel.getByText("Saving chore status…")).toBeVisible();
      await page.clock.runFor(5_000);
      await expect(panel.getByText("The chore status change couldn’t be confirmed.")).toBeVisible();

      if (today) await expect(complete).toBeDisabled();
      else await expect(complete).toHaveCount(0);
      await expect(panel.getByRole("button", { name: "Review current checklist" })).toBeDisabled();
      const retry = panel.getByRole("button", { name: "Retry completion change" });
      await expect(retry).toBeEnabled();
      expect(writes).toHaveLength(1);
      const replay = page.waitForResponse(completion);
      await retry.tap();
      expect((await replay).status()).toBe(200);
      await expect(
        panel.getByRole("checkbox", { name: "Pack swim bag, Robin", checked: true }),
      ).toBeEnabled();
      await expect(panel.getByRole("alert")).toHaveCount(0);
      expect(writes).toEqual([writes[0], writes[0]]);
    } finally {
      release.resolve();
    }
  });
}

test("Calendar requires a fresh check-off after a rejected zone is restored", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const url = await seed(request, emptyHousehold, 1);
  const prepUrl = `${url}/preparation`;
  await link(request, prepUrl, task.id);
  await page.clock.install({ time: evening.epochMilliseconds - 1000 });
  await page.clock.pauseAt(evening.epochMilliseconds);
  const ready = page.waitForResponse(`${emptyHousehold}/api/changes`);

  const path = `/calendar?date=${date}&calendarView=agenda`;
  await page.goto(emptyHousehold + path);
  await ready;
  await page.getByRole("button", { name: /Swim lesson/u }).tap();
  await page.clock.runFor(120);
  await settledSheet(page.getByRole("dialog", { name: appointment.title }));
  const panel = page.getByRole("region", { name: "Departure preparation" });
  const complete = panel.getByRole("checkbox", { name: "Pack swim bag, Robin", checked: false });
  await expect(complete).toBeEnabled();

  const hold = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const completion = `${prepUrl}/*/completion`;
  const setting = `${emptyHousehold}/api/household/time-zone`;
  const writes: string[] = [];
  await page.route(completion, async (route) => {
    const body = Schema.decodeUnknownSync(PreparationCompletion)(route.request().postDataJSON());
    writes.push(body.operationId);
    started.resolve();
    await hold.promise;
    await route.continue();
  });
  const denied = page.waitForResponse(completion);

  try {
    await complete.tap();
    await started.promise;
    const switched = page.waitForResponse((r) => r.url() === setting && r.ok());
    await expect(
      await request.put(setting, { data: { timeZone: "America/Denver", version: 0 } }),
    ).toBeOK();
    await switched;
  } finally {
    hold.resolve();
  }

  expect((await denied).status()).toBe(409);
  const alert = panel.getByText(/household time zone changed/i);
  await expect(alert).toBeVisible();
  await expect(complete).toBeEnabled();
  const reset = page.waitForResponse((r) => r.url() === setting && r.ok());
  await expect(await request.put(setting, { data: { timeZone: null, version: 1 } })).toBeOK();
  await reset;
  await expect(page.getByRole("button", { name: "Refresh time zone" })).toHaveCount(0);
  await expect(alert).toBeVisible();
  await expect(complete).toBeEnabled();
  expect(writes).toHaveLength(1);
  const accepted = page.waitForResponse(completion);
  await complete.tap();
  expect((await accepted).status()).toBe(200);
  await expect(
    panel.getByRole("checkbox", { name: "Pack swim bag, Robin", checked: true }),
  ).toBeEnabled();
  expect(writes).toHaveLength(2);
  expect(writes[1]).not.toBe(writes[0]);
});
