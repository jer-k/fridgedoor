import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { Schema } from "effect";
import { DateValue } from "../../packages/calendar/src/model-entry.ts";
import {
  allocateAppEventUid,
  StoredEvent,
  type Series,
} from "../../packages/domain/src/calendar.ts";
import { test as base } from "../support/isolated-household.ts";
import { pickOption } from "../support/pick-controls.ts";
import { settledSheet } from "../support/settled-sheet.ts";

const day = "2026-12-12";

const test = base.extend<{ calendar: { id: string; pageUrl: string; eventsUrl: string } }>({
  calendar: async ({ request, emptyHousehold }, use) => {
    const id = crypto.randomUUID();

    const member = await request.post(`${emptyHousehold}/api/members`, {
      data: { id, name: "Calendar removal fixture", colour: "#27634c" },
    });

    expect(member.status()).toBe(201);

    const calendar = await request.post(`${emptyHousehold}/api/calendars`, {
      data: {
        value: { id, name: "Calendar removal tests", colour: "#27634c", timeZone: "UTC" },
        source: "local",
        ownerId: id,
      },
    });

    expect(calendar.status()).toBe(201);

    await use({
      id,
      pageUrl: `${emptyHousehold}/calendar?date=${day}&calendarView=agenda&member=${id}`,
      eventsUrl: `${emptyHousehold}/api/calendars/${id}/events`,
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

  const editor = page.getByRole("dialog", { name: "Edit event" });
  await settledSheet(editor);

  return editor;
}

test("confirms a one-off deletion and restores focus to Calendar @chromium-tablet", async ({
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

  const confirm = page.getByRole("alertdialog", { name: "Delete this event?" });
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

test("restores focus after a deletion when the page is released late", async ({
  page,
  request,
  calendar,
}) => {
  const title = "Garden visit";
  await seed(request, calendar.eventsUrl, {
    event: { uid: "garden-visit", calendarId: calendar.id, title, start: date(day) },
    overrides: [],
  });
  await page.goto(calendar.pageUrl);
  const editor = await openEditor(page, title);
  await editor.getByRole("button", { name: "Delete event" }).click();

  const remove = page.getByRole("button", { name: "Delete this event" });
  await expect(remove).toBeEnabled();
  const add = page.locator(".calendar-add-event");
  await add.evaluate((button: HTMLElement) => {
    button.focus = () => Reflect.deleteProperty(button, "focus");
  });
  await remove.click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Garden visit/ })).toHaveCount(0);
  await expect(add).toBeFocused();
});

test("cancels the selected moved occurrence with its original key", async ({
  page,
  request,
  calendar,
}, testInfo) => {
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
  const wall = testInfo.project.name.includes("wall");

  await page.goto(`${calendar.pageUrl}${wall ? "&density=wall" : ""}`);
  const editor = await openEditor(page, "Moved bike ride");
  await expect(editor.getByRole("button", { name: "Delete entire series" })).toBeEnabled();

  const scope = editor.getByRole("combobox", { name: "Apply changes to" });
  expect((await scope.boundingBox())?.height).toBeGreaterThanOrEqual(wall ? 56 : 44);

  const [cancel, save] = await Promise.all([
    editor.getByRole("button", { name: "Cancel", exact: true }).boundingBox(),
    editor.getByRole("button", { name: "Save event" }).boundingBox(),
  ]);

  expect(save).toMatchObject({ y: cancel?.y });

  await editor.getByRole("button", { name: "Cancel this occurrence" }).click();

  const confirm = page.getByRole("alertdialog", { name: "Cancel this occurrence?" });
  const back = confirm.getByRole("button", { name: "Back to edit" });
  const remove = confirm.getByRole("button", { name: "Cancel occurrence", exact: true });

  await expect(confirm.getByText("Moved bike ride", { exact: false })).toBeVisible();
  await expect(back).toBeFocused();
  await settledSheet(confirm);

  for (const action of [back, remove]) {
    const bounds = await action.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(wall ? 56 : 44);
    expect(bounds?.height).toBeGreaterThanOrEqual(wall ? 56 : 44);
  }

  await remove.click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Moved bike ride/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Daily bike ride/ })).toBeVisible();
  const response = await request.get(`${calendar.eventsUrl}/${uid}`);
  const current = Schema.decodeUnknownSync(StoredEvent)(await response.json());
  expect(current.value.overrides).toEqual([{ ...moved, cancelled: true }]);
});

test("reviews and confirms whole-series removal with saved exceptions after a same-count conflict", async ({
  page,
  request,
  calendar,
}) => {
  const uid = allocateAppEventUid();
  const title = "Regular trail walk";

  const edited = {
    recurrenceId: date(day),
    cancelled: false,
    patch: { title: "Edited trail walk" },
  };

  const cancelled = {
    recurrenceId: date("2026-12-11"),
    cancelled: true,
    patch: { title: "Edited before cancellation" },
  };

  const stored = await seed(request, calendar.eventsUrl, {
    event: {
      uid,
      calendarId: calendar.id,
      title,
      start: cancelled.recurrenceId,
      rrule: { freq: "DAILY" },
    },
    overrides: [edited, cancelled],
  });

  const storedUrl = `${calendar.eventsUrl}/${uid}`;
  await page.goto(calendar.pageUrl);
  const editor = await openEditor(page, edited.patch.title);
  await pickOption(editor.getByRole("combobox", { name: "Apply changes to" }), "This event");
  await editor.getByRole("textbox", { name: "Title" }).fill("Unsubmitted trail walk");
  const chooseSeries = editor.getByRole("button", { name: "Delete entire series" });
  await chooseSeries.click();
  const confirm = page.getByRole("alertdialog", { name: "Delete this entire series?" });
  const back = confirm.getByRole("button", { name: "Back to edit" });
  await expect(confirm.getByText(/Every past and future occurrence/)).toBeVisible();
  await expect(confirm.getByText(/Regular trail walk/)).toBeVisible();
  await expect(confirm.getByText(/1 individual edit and 1 cancellation/)).toBeVisible();
  await back.click();
  await expect(confirm).toHaveCount(0);
  await expect(chooseSeries).toBeFocused();
  await expect(editor.getByRole("textbox", { name: "Title" })).toHaveValue(
    "Unsubmitted trail walk",
  );
  expect((await request.get(storedUrl)).status()).toBe(200);
  await chooseSeries.click();

  const newTitle = "Renamed trail occurrence";

  const remote = {
    ...stored,
    value: { ...stored.value, overrides: [{ ...edited, patch: { title: newTitle } }, cancelled] },
  };

  expect((await request.put(storedUrl, { data: remote })).status()).toBe(200);
  const remove = confirm.getByRole("button", { name: "Delete every occurrence" });
  await remove.click();
  await expect(confirm).toHaveCount(0);
  await expect(editor.getByRole("alert")).toContainText("changed on another device");
  await expect(chooseSeries).toBeDisabled();
  await expect(editor.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await expect(editor.getByRole("textbox", { name: "Title" })).toHaveValue(
    "Unsubmitted trail walk",
  );

  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  const refreshed = await openEditor(page, newTitle);
  await refreshed.getByRole("button", { name: "Delete entire series" }).click();
  await expect(confirm.getByText(/1 individual edit and 1 cancellation/)).toBeVisible();
  await remove.click();
  await expect(confirm).toHaveCount(0);
  await expect(refreshed).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(newTitle, "u") })).toHaveCount(0);
  expect((await request.get(storedUrl)).status()).toBe(404);
});

test("keeps a local series with a stamped exception read-only", async ({
  page,
  request,
  calendar,
}) => {
  const uid = allocateAppEventUid();
  const title = "Family practice";
  await seed(request, calendar.eventsUrl, {
    event: { uid, calendarId: calendar.id, title, start: date(day), rrule: { freq: "DAILY" } },
    overrides: [
      {
        recurrenceId: date("2026-12-13"),
        cancelled: false,
        patch: { title: "Imported practice", dtstamp: "2026-12-01T09:00:00Z" },
      },
    ],
  });

  await page.goto(calendar.pageUrl);

  const read = page.waitForResponse(
    (response) => response.url() === `${calendar.eventsUrl}/${uid}` && response.ok(),
  );

  await page.getByRole("button", { name: new RegExp(title, "u") }).click();
  await read;
  const details = page.getByRole("dialog", { name: title, exact: true });
  await expect(details).toBeVisible();
  await expect(details.getByRole("button", { name: "Edit event" })).toHaveCount(0);
});
