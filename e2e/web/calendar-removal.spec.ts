import { expect, test as base, type APIRequestContext, type Page } from "@playwright/test";
import { Schema } from "effect";
import { DateValue } from "../../packages/calendar/src/model-entry.ts";
import {
  allocateAppEventUid,
  StoredEvent,
  type Series,
} from "../../packages/domain/src/calendar.ts";

const day = "2026-12-12";

const test = base.extend<{ calendar: { id: string; pageUrl: string; eventsUrl: string } }>({
  calendar: async ({ request }, use) => {
    const id = crypto.randomUUID();

    const member = await request.post("/api/members", {
      data: { id, name: "Calendar removal fixture", colour: "#27634c" },
    });

    expect(member.status()).toBe(201);

    const calendar = await request.post("/api/calendars", {
      data: {
        value: { id, name: "Calendar removal tests", colour: "#27634c", timeZone: "UTC" },
        source: "local",
        ownerId: id,
      },
    });

    expect(calendar.status()).toBe(201);

    await use({
      id,
      pageUrl: `/calendar?date=${day}&calendarView=agenda&member=${id}`,
      eventsUrl: `/api/calendars/${id}/events`,
    });
  },
});

test.use({ timezoneId: "UTC", locale: "en-US" });

const date = (value: string) => DateValue.make({ value });

async function seed(request: APIRequestContext, eventsUrl: string, data: typeof Series.Type) {
  const response = await request.post(eventsUrl, { data });
  expect(response.status()).toBe(201);

  return Schema.decodeUnknownSync(StoredEvent)(await response.json());
}

async function openEditor(page: Page, title: string) {
  await page.getByRole("button", { name: new RegExp(title, "u") }).click();
  await page
    .getByRole("dialog", { name: title, exact: true })
    .getByRole("button", { name: "Edit event" })
    .click();

  return page.getByRole("dialog", { name: "Edit event" });
}

test("confirms a one-off deletion and restores focus to Calendar", async ({
  page,
  request,
  calendar,
}) => {
  const title = "Garden visit";
  const uid = "garden-visit";
  await seed(request, calendar.eventsUrl, {
    event: { uid, calendarId: calendar.id, title, start: date(day) },
    overrides: [],
  });
  const storedUrl = `${calendar.eventsUrl}/${uid}`;
  await page.goto(calendar.pageUrl);
  const editor = await openEditor(page, title);
  const remove = editor.getByRole("button", { name: "Delete event" });
  await remove.press("Enter");

  const confirm = page.getByRole("dialog", { name: "Delete this event?" });
  const back = confirm.getByRole("button", { name: "Back to edit" });
  await expect(back).toBeFocused();
  await expect(confirm.getByText(title, { exact: false })).toBeVisible();
  await back.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(remove).toBeFocused();
  expect((await request.get(storedUrl)).status()).toBe(200);

  await remove.click();
  await confirm.getByRole("button", { name: "Delete this event" }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Garden visit/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add event" })).toBeFocused();
  expect((await request.get(storedUrl)).status()).toBe(404);
});

test("cancels the selected moved occurrence with its original key", async ({
  page,
  request,
  calendar,
}) => {
  const uid = allocateAppEventUid();
  const recurrenceId = date("2026-12-11");
  const start = date(day);
  const moved = { recurrenceId, cancelled: false, patch: { title: "Moved bike ride", start } };
  await seed(request, calendar.eventsUrl, {
    event: {
      uid,
      calendarId: calendar.id,
      title: "Daily bike ride",
      start: recurrenceId,
      rrule: { freq: "DAILY" },
    },
    overrides: [moved],
  });
  await page.goto(calendar.pageUrl);
  const editor = await openEditor(page, "Moved bike ride");
  await expect(editor.getByRole("button", { name: "Delete entire series" })).toHaveCount(0);
  await editor.getByRole("button", { name: "Cancel this occurrence" }).click();

  const confirm = page.getByRole("dialog", { name: "Cancel this occurrence?" });
  await expect(confirm.getByText("Moved bike ride", { exact: false })).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel occurrence", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Moved bike ride/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Daily bike ride/ })).toBeVisible();
  const response = await request.get(`${calendar.eventsUrl}/${uid}`);
  const current = Schema.decodeUnknownSync(StoredEvent)(await response.json());
  expect(current.value.overrides).toEqual([{ ...moved, cancelled: true }]);
});

test("requires a distinct whole-series confirmation and preserves a stale edit", async ({
  page,
  request,
  calendar,
}) => {
  const uid = allocateAppEventUid();
  const title = "Regular trail walk";

  const stored = await seed(request, calendar.eventsUrl, {
    event: { uid, calendarId: calendar.id, title, start: date(day), rrule: { freq: "DAILY" } },
    overrides: [],
  });

  const storedUrl = `${calendar.eventsUrl}/${uid}`;
  await page.goto(calendar.pageUrl);
  const editor = await openEditor(page, title);
  await editor.getByRole("combobox", { name: "Apply changes to" }).selectOption("this");
  await editor.getByRole("textbox", { name: "Title" }).fill("Unsubmitted trail walk");
  await editor.getByRole("button", { name: "Delete entire series" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete this entire series?" });
  await expect(confirm.getByText(/Every past and future occurrence/)).toBeVisible();

  const remote = {
    ...stored,
    value: { ...stored.value, event: { ...stored.value.event, title: "Renamed trail walk" } },
  };

  expect((await request.put(storedUrl, { data: remote })).status()).toBe(200);
  const remove = confirm.getByRole("button", { name: "Delete every occurrence" });
  await remove.click();
  await expect(confirm.getByRole("alert")).toContainText("changed on another device");
  await expect(remove).toBeDisabled();
  await confirm.getByRole("button", { name: "Back to edit" }).click();
  await expect(editor.getByRole("textbox", { name: "Title" })).toHaveValue(
    "Unsubmitted trail walk",
  );

  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  const refreshed = await openEditor(page, "Renamed trail walk");
  await refreshed.getByRole("button", { name: "Delete entire series" }).click();
  await remove.click();
  await expect(refreshed).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Renamed trail walk/ })).toHaveCount(0);
  expect((await request.get(storedUrl)).status()).toBe(404);
});
