import AxeBuilder from "@axe-core/playwright";
import { devices, expect, type APIRequestContext, type Page } from "@playwright/test";
import { Schema } from "effect";
import { DateValue, ZonedValue } from "../../packages/calendar/src/model-entry.ts";
import {
  allocateAppEventUid,
  StoredEvent,
  type Series,
} from "../../packages/domain/src/calendar.ts";
import { asked, captureBack, measure, tapOutside, ways } from "../support/discard-question.ts";
import { test as base } from "../support/isolated-household.ts";
import { pickOption } from "../support/pick-controls.ts";
import { settledSheet } from "../support/settled-sheet.ts";

const day = "2026-12-12";

const test = base.extend<{
  calendar: { id: string; eventsUrl: string; open: () => Promise<void> };
}>({
  calendar: async ({ page, request, emptyHousehold }, use, testInfo) => {
    const id = "family";

    const member = await request.post(`${emptyHousehold}/api/members`, {
      data: { id, name: "Ada", colour: "#27634c" },
    });

    expect(member.status()).toBe(201);

    const calendar = await request.post(`${emptyHousehold}/api/calendars`, {
      data: {
        value: { id, name: "Family", colour: "#27634c", timeZone: "UTC" },
        source: "local",
        ownerId: id,
      },
    });

    expect(calendar.status()).toBe(201);
    const density = testInfo.project.name.includes("wall") ? "&density=wall" : "";

    await use({
      id,
      eventsUrl: `${emptyHousehold}/api/calendars/${id}/events`,
      open: async () => {
        await page.goto(
          `${emptyHousehold}/calendar?date=${day}&calendarView=agenda&member=${id}${density}`,
        );
      },
    });
  },
});

test.use({ timezoneId: "UTC", locale: "en-US" });

async function seed(request: APIRequestContext, eventsUrl: string, data: typeof Series.Type) {
  const response = await request.post(eventsUrl, { data });
  expect(response.status()).toBe(201);

  return Schema.decodeUnknownSync(StoredEvent)(await response.json());
}

function seedDentist(request: APIRequestContext, calendar: { id: string; eventsUrl: string }) {
  return seed(request, calendar.eventsUrl, {
    event: {
      uid: "dentist",
      calendarId: calendar.id,
      title: "Dentist",
      start: DateValue.make({ value: day }),
    },
    overrides: [],
  });
}

async function addEvent(page: Page) {
  await page.getByRole("button", { name: "Add event", exact: true }).tap();
  const sheet = page.getByRole("dialog", { name: "Add event" });
  await settledSheet(sheet);
  await expect(sheet.getByRole("combobox", { name: "Calendar" })).toBeFocused();

  return sheet;
}

async function editEvent(page: Page, title: string) {
  await page.getByRole("button", { name: new RegExp(title, "u") }).tap();
  await page
    .getByRole("dialog", { name: title, exact: true })
    .getByRole("button", { name: "Edit event" })
    .tap();

  const sheet = page.getByRole("dialog", { name: "Edit event" });
  await settledSheet(sheet);

  return sheet;
}

test("an event asks before losing a change, and an outside tap does nothing @phone @tablet @landscape", async ({
  page,
  request,
  browserName,
  calendar,
}) => {
  await seedDentist(request, calendar);
  const { question, keep, discard } = asked(page);
  await calendar.open();
  const { "a tap outside": _, ...closings } = ways;

  const sheet = await editEvent(page, "Dentist");
  await tapOutside(page, sheet);
  await settledSheet(sheet);
  await expect(question).toHaveCount(0);
  await ways.Escape(page);
  await expect(sheet).toHaveCount(0);
  await expect(question).toHaveCount(0);

  await editEvent(page, "Dentist");
  const title = sheet.getByRole("textbox", { name: "Title" });
  await title.fill("Dentist and hygienist");
  await tapOutside(page, sheet);
  await settledSheet(sheet);
  await expect(question).toHaveCount(0);
  const notes = sheet.getByRole("textbox", { name: "Notes" });

  for (const [way, close] of Object.entries(closings)) {
    await test.step(way, async () => {
      await notes.focus();
      await settledSheet(sheet);
      const before = await measure(notes);

      await close(page, sheet, browserName);
      await expect(keep).toBeFocused();
      await expect(question).toContainText("You’ll lose what you changed.");
      await keep.tap();
      await expect(question).toHaveCount(0);
      await expect(notes).toBeFocused();
      await expect(title).toHaveValue("Dentist and hygienist");
      await expect.poll(() => measure(notes)).toEqual(before);
    });
  }

  await ways.Escape(page);
  await settledSheet(question);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await discard.tap();
  await expect(sheet).toHaveCount(0);

  await editEvent(page, "Dentist");
  await title.fill("Another title");
  await sheet.getByRole("button", { name: "Cancel" }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(question).toHaveCount(0);

  const composer = await addEvent(page);
  await composer.getByRole("textbox", { name: "Title" }).fill("Swimming");
  await ways["the X"](page, composer);
  await discard.tap();
  await expect(composer).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add event", exact: true })).toBeFocused();
});

test("an event ignores closing while it saves, and asks again after a failed save", async ({
  page,
  browserName,
  calendar,
}) => {
  const { question } = asked(page);
  const held = Promise.withResolvers<void>();

  await page.route(calendar.eventsUrl, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await held.promise;
    await route.fulfill({ status: 503 });
  });

  await calendar.open();
  const sheet = await addEvent(page);
  await sheet.getByRole("textbox", { name: "Title" }).fill("Swimming");
  const save = sheet.getByRole("button", { name: "Save event" });
  await save.tap();
  await expect(sheet.getByRole("button", { name: "Cancel" })).toBeDisabled();

  const x = sheet.getByRole("button", { name: "Close", exact: true });
  await expect(x).toHaveAttribute("aria-disabled", "true");
  const target = await measure(x);
  await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2);
  await expect(question).toHaveCount(0);
  const { "the X": _, ...otherWays } = ways;

  for (const close of Object.values(otherWays)) {
    await close(page, sheet, browserName);
    await settledSheet(sheet);
    await expect(question).toHaveCount(0);
  }

  held.resolve();
  await expect(save).toBeEnabled();
  await expect(x).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(question).toContainText("You’ll lose what you changed.");
});

test("the removal question and the discard question are never open together", async ({
  page,
  request,
  calendar,
}) => {
  await seedDentist(request, calendar);
  const { question, keep } = asked(page);
  await calendar.open();
  const sheet = await editEvent(page, "Dentist");
  const title = sheet.getByRole("textbox", { name: "Title" });
  await title.fill("Dentist and hygienist");
  const remove = sheet.getByRole("button", { name: "Delete event" });
  await remove.tap();
  const removal = page.getByRole("alertdialog", { name: "Delete this event?" });
  await expect(removal).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(removal).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(remove).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(question).toBeVisible();
  await expect(removal).toHaveCount(0);
  await settledSheet(question);
  await keep.tap();
  await expect(question).toHaveCount(0);
  await expect(title).toHaveValue("Dentist and hygienist");
});

test("an event removed elsewhere leaves the question up and the draft in place", async ({
  page,
  request,
  calendar,
}) => {
  const stored = await seedDentist(request, calendar);
  const { question, keep, discard } = asked(page);
  await calendar.open();
  const sheet = await editEvent(page, "Dentist");
  const title = sheet.getByRole("textbox", { name: "Title" });
  await title.fill("Dentist and hygienist");
  await page.keyboard.press("Escape");
  await expect(question).toBeVisible();

  const removed = await request.delete(
    `${calendar.eventsUrl}/dentist?version=${encodeURIComponent(stored.version)}`,
  );

  expect(removed.ok()).toBe(true);
  await expect(page.getByRole("button", { name: /Dentist/u, includeHidden: true })).toHaveCount(0);
  await expect(question).toBeVisible();
  await keep.tap();
  await expect(title).toHaveValue("Dentist and hygienist");
  await page.keyboard.press("Escape");
  await discard.tap();
  await expect(sheet).toHaveCount(0);
  await expect(question).toHaveCount(0);
});

test("a change from another device doesn't make an untouched event ask", async ({
  page,
  request,
  calendar,
}) => {
  const series = {
    uid: allocateAppEventUid(),
    calendarId: calendar.id,
    title: "Swimming",
    start: DateValue.make({ value: day }),
    rrule: { freq: "WEEKLY" as const },
  };

  const stored = await seed(request, calendar.eventsUrl, { event: series, overrides: [] });
  const { question } = asked(page);
  await calendar.open();
  const sheet = await editEvent(page, "Swimming");
  await pickOption(sheet.getByRole("combobox", { name: "Apply changes to" }), "All events");

  const changed = await request.put(`${calendar.eventsUrl}/${series.uid}`, {
    data: {
      version: stored.version,
      value: { event: { ...series, title: "Diving" }, overrides: [] },
    },
  });

  expect(changed.ok()).toBe(true);
  await expect(page.getByRole("button", { name: /Diving/u, includeHidden: true })).not.toHaveCount(
    0,
  );
  await expect(sheet.getByRole("textbox", { name: "Title" })).toHaveValue("Swimming");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(question).toHaveCount(0);
});

test.describe("on Android", () => {
  test.use({ userAgent: devices["Pixel 7"].userAgent });

  test("Back asks before losing an event's change, and Back again keeps editing", async ({
    page,
    browserName,
    request,
    calendar,
  }) => {
    test.skip(browserName !== "chromium", "Android's Back reaches the page through CloseWatcher.");

    const back = await captureBack(page);
    const { question } = asked(page);
    await seed(request, calendar.eventsUrl, {
      event: {
        uid: "lesson",
        calendarId: calendar.id,
        title: "School",
        start: ZonedValue.make({ value: day + "T12:00:00", timeZone: "UTC" }),
      },
      overrides: [],
    });
    await calendar.open();
    await page.getByRole("button", { name: /School/u }).tap();
    const minutes = page.getByRole("textbox", { name: "Travel minutes" });
    await minutes.fill("17");
    await back();
    await expect(question).toBeVisible();
    await back();
    await expect(minutes).toBeFocused();
    await expect(minutes).toHaveValue("17");
    await minutes.fill("");
    await back();
    await expect(minutes).toHaveCount(0);
    await expect(question).toHaveCount(0);

    let sheet = await addEvent(page);
    await back();
    await expect(sheet).toHaveCount(0);

    sheet = await addEvent(page);
    const title = sheet.getByRole("textbox", { name: "Title" });
    await title.fill("Swimming");
    await back();
    await expect(question).toBeVisible();
    await back();
    await expect(question).toHaveCount(0);
    await expect(title).toBeFocused();
    await expect(title).toHaveValue("Swimming");
  });
});

test("an event keeps independent raw start and end dates through the picker and discard question", async ({
  page,
  request,
  calendar,
}) => {
  await seedDentist(request, calendar);
  await calendar.open();
  const { keep, question } = asked(page);
  const sheet = await editEvent(page, "Dentist");
  const start = sheet.getByRole("textbox", { name: "Start date" });
  const end = sheet.getByRole("textbox", { name: "Last day" });
  const writes: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes(calendar.eventsUrl) && req.method() !== "GET") writes.push(req.method());
  });
  await start.fill("08/1");
  await start.press("Escape");
  await expect(keep).toBeFocused();
  await keep.tap();
  await expect(start).toBeFocused();
  await expect(start).toHaveValue("08/1");
  await end.fill("02/30/2027");
  await end.press("Tab");
  await expect(start).toHaveValue("08/1");

  for (const input of [start, end]) await expect(input).not.toHaveAttribute("aria-invalid", "true");
  await sheet.getByRole("button", { name: "Save event" }).tap();

  for (const input of [start, end]) {
    await expect(input).toHaveAccessibleDescription(/valid date.*MM\/DD\/YYYY/u);
  }

  const picker = sheet.getByRole("button", { name: "Choose date for Start date" });
  await picker.tap();

  const original = page
    .getByRole("dialog", { name: "Start date" })
    .getByRole("button", { name: /December 12, 2026/u });

  await expect(original).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(picker).toBeFocused();
  await expect(start).toHaveValue("08/1");
  await expect(question).toHaveCount(0);
  await picker.tap();
  await original.tap();
  await expect(start).toHaveValue("12/12/2026");
  await expect(end).toHaveValue("02/30/2027");
  await end.press("Escape");
  await keep.tap();
  await expect(end).toBeFocused();
  await expect(end).toHaveValue("02/30/2027");
  await end.fill("12/12/2026");
  await end.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(question).toHaveCount(0);
  expect(writes).toEqual([]);
});
