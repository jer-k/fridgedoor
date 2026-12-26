import { expect, type Locator, type Page } from "@playwright/test";
import { Schema } from "effect";
import { randomUUID } from "node:crypto";
import { ZonedValue } from "../../packages/calendar/src/model-entry.ts";
import { StoredEvent } from "../../packages/domain/src/calendar.ts";
import { test as base } from "../support/isolated-household.ts";
import { pickOption } from "../support/pick-controls.ts";
import { settledSheet } from "../support/settled-sheet.ts";

const timeZone = "America/Los_Angeles";

const day = "2026-12-12";

const readEvent = Schema.decodeUnknownSync(StoredEvent);

const readSeries = Schema.decodeUnknownSync(Schema.Array(StoredEvent));

const test = base.extend<{ calendarId: string }>({
  calendarId: async ({ page, request, emptyHousehold }, use, { project }) => {
    const id = `metadata-${randomUUID()}`;

    const response = await request.post(`${emptyHousehold}/api/calendars`, {
      data: {
        source: "local",
        ownerId: null,
        value: { id, name: id, colour: "#27634c", timeZone },
      },
    });

    expect(response.status()).toBe(201);

    if (project.name.includes("phone")) await page.setViewportSize({ width: 320, height: 640 });

    const density = project.name.includes("wall") ? "&density=wall" : "";

    await page.goto(`${emptyHousehold}/calendar?date=${day}&calendarView=agenda${density}`);
    await use(id);
  },
});

test.use({ timezoneId: timeZone, locale: "en-US" });

const notes = (editor: Locator) => editor.getByRole("textbox", { name: "Notes", exact: true });

const location = (editor: Locator) =>
  editor.getByRole("textbox", { name: "Location", exact: true });

const save = (editor: Locator) => editor.getByRole("button", { name: "Save event", exact: true });

const scope = (editor: Locator) => editor.getByRole("combobox", { name: "Apply changes to" });

const eventButton = (page: Page, title: string) => page.getByRole("button", { name: title });

async function openEdit(page: Page, title: string) {
  await eventButton(page, title).tap();
  const details = page.getByRole("dialog", { name: title, exact: true });
  const edit = details.getByRole("button", { name: "Edit event" });
  await expect(edit).toBeEnabled();
  await edit.tap();

  const editor = page.getByRole("dialog", { name: "Edit event", exact: true });
  await settledSheet(editor);

  return editor;
}

function writeResponse(page: Page, path: string, method: "POST" | "PUT") {
  return page.waitForResponse(
    (response) => response.url() === path && response.request().method() === method,
  );
}

test("creates, clears and preserves a conflicting location and notes draft", async ({
  page,
  request,
  emptyHousehold,
  calendarId,
}) => {
  const events = `${emptyHousehold}/api/calendars/${calendarId}/events`;
  const title = `Picnic ${calendarId.slice(9, 17)}`;
  const description = "Bring water\n\nMeet by the <gate>";
  const add = page.getByRole("button", { name: "Add event", exact: true });
  await add.tap();

  const creator = page.getByRole("dialog", { name: "Add event", exact: true });
  await settledSheet(creator);
  await pickOption(creator.getByRole("combobox", { name: "Calendar", exact: true }), calendarId);
  await creator.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await location(creator).fill("Garden");
  await notes(creator).fill(description);
  await expect(notes(creator)).toBeFocused();
  expect(await creator.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
    true,
  );

  const created = writeResponse(page, events, "POST");
  await save(creator).tap();
  const createResponse = await created;
  expect(createResponse.status()).toBe(201);
  const original = readEvent(await createResponse.json());
  const event = `${events}/${original.value.event.uid}`;
  expect(original.value.event).toMatchObject({ location: "Garden", description });
  await expect(add).toBeFocused();

  await eventButton(page, title).tap();
  const details = page.getByRole("dialog", { name: title, exact: true });
  await expect(details.getByText("Garden", { exact: true })).toBeVisible();
  const renderedNotes = details.getByText(description, { exact: true });
  await expect(renderedNotes).toHaveJSProperty("textContent", description);
  await expect(renderedNotes).toHaveCSS("white-space", "pre-wrap");
  await details.getByRole("button", { name: "Close", exact: true }).press("Enter");
  await expect(eventButton(page, title)).toBeFocused();

  const editor = await openEdit(page, title);
  await expect(notes(editor)).toHaveValue(description);
  await expect(location(editor)).toHaveValue("Garden");
  await location(editor).fill("");

  const cleared = writeResponse(page, event, "PUT");
  await save(editor).tap();
  const clearResponse = await cleared;
  expect(clearResponse.ok()).toBe(true);
  const saved = readEvent(await clearResponse.json());
  const { location: _location, ...unchanged } = original.value.event;
  expect(clearResponse.request().postDataJSON()).toEqual({
    ...original,
    value: { event: unchanged, overrides: [] },
  });
  expect(saved.value.event).toEqual(unchanged);
  await expect(eventButton(page, title)).toBeFocused();

  await openEdit(page, title);
  const localNotes = "Bring a blanket\nBring fruit";
  await location(editor).fill("Orchard");
  await notes(editor).fill(localNotes);
  const remote = { ...unchanged, description: "Changed on another device" };

  const update = await request.put(event, {
    data: { ...saved, value: { ...saved.value, event: remote } },
  });

  expect(update.ok()).toBe(true);

  await save(editor).tap();
  await expect(editor.getByRole("alert")).toContainText("This event changed on another device");
  await expect(location(editor)).toHaveValue("Orchard");
  await expect(notes(editor)).toHaveValue(localNotes);
  await expect(save(editor)).toBeDisabled();
  expect(readEvent(await (await request.get(event)).json()).value.event).toEqual(remote);
});

test("edits metadata across series scopes from the original slot of a moved occurrence", async ({
  page,
  request,
  emptyHousehold,
  calendarId,
}) => {
  const uid = `fridgedoor-${randomUUID()}`;
  const title = `Makeup lesson ${calendarId.slice(9, 17)}`;
  const events = `${emptyHousehold}/api/calendars/${calendarId}/events`;
  const path = `${events}/${uid}/edit`;
  const at = (value: string) => ZonedValue.make({ value, timeZone });
  const recurrenceId = at(`${day}T09:00:00`);

  const master = {
    uid,
    calendarId,
    title: "Weekly lesson",
    location: "Main pool",
    description: "Bring a towel",
    start: at("2026-12-05T09:00:00"),
    duration: "PT1H",
    rrule: { freq: "WEEKLY" },
  };

  const moved = {
    recurrenceId,
    cancelled: false,
    patch: { title, start: at(`${day}T11:00:00`), location: "Teaching pool" },
  };

  const cancellation = { recurrenceId: at("2026-12-26T09:00:00"), cancelled: true };
  const overrides = [moved, cancellation];
  const seeded = await request.post(events, { data: { event: master, overrides } });
  expect(seeded.status()).toBe(201);
  const original = readEvent(await seeded.json());

  const editor = await openEdit(page, title);
  await expect(notes(editor)).toHaveCount(0);
  await pickOption(scope(editor), "All events");
  await expect(location(editor)).toHaveValue("Main pool");
  const description = "Bring a towel\n\nCheck in at the desk";
  await notes(editor).fill(description);

  const all = writeResponse(page, path, "POST");
  await save(editor).tap();
  const allResponse = await all;
  expect(allResponse.ok()).toBe(true);
  expect(allResponse.request().postDataJSON()).toEqual({
    version: original.version,
    timeZone,
    edit: { scope: "all", patch: { description } },
  });
  const [allSaved] = readSeries(await allResponse.json());
  expect(allSaved?.value.event).toMatchObject({ ...master, description });
  expect(allSaved?.value.overrides).toHaveLength(overrides.length);
  expect(allSaved?.value.overrides).toEqual(expect.arrayContaining(overrides));
  await expect(eventButton(page, title)).toBeFocused();

  await openEdit(page, title);
  await pickOption(scope(editor), "This event");
  await expect(location(editor)).toHaveValue("Teaching pool");
  await expect(notes(editor)).toHaveValue(description);
  await location(editor).fill("");

  const one = writeResponse(page, path, "POST");
  await save(editor).tap();
  const oneResponse = await one;
  expect(oneResponse.ok()).toBe(true);
  expect(oneResponse.request().postDataJSON()).toEqual({
    version: allSaved?.version,
    timeZone,
    edit: { scope: "this", recurrenceId, patch: { location: "" } },
  });
  const [oneSaved] = readSeries(await oneResponse.json());
  const retained = [{ ...moved, patch: { ...moved.patch, location: "" } }, cancellation];
  expect(oneSaved?.value.overrides).toHaveLength(retained.length);
  expect(oneSaved?.value.overrides).toEqual(expect.arrayContaining(retained));

  await expect(eventButton(page, title)).toBeFocused();
  await openEdit(page, title);
  await pickOption(scope(editor), "This and following");
  await expect(editor.getByRole("button", { name: /^Start time/u })).toHaveText("9:00 AM");
  await expect(location(editor)).toHaveValue("Main pool");
  await notes(editor).fill("");

  const following = writeResponse(page, path, "POST");
  await save(editor).tap();
  const followingResponse = await following;
  expect(followingResponse.ok()).toBe(true);
  expect(followingResponse.request().postDataJSON()).toEqual({
    version: oneSaved?.version,
    timeZone,
    edit: {
      scope: "following",
      recurrenceId,
      patch: { description: "" },
      newUid: expect.any(String),
    },
  });
  const split = readSeries(await followingResponse.json());
  expect(split).toMatchObject([
    { value: { event: { uid, description }, overrides: [] } },
    {
      value: {
        event: { start: recurrenceId, location: "Main pool", description: "" },
        overrides: expect.arrayContaining(retained),
      },
    },
  ]);
  expect(split[1]?.value.overrides).toHaveLength(retained.length);
  await expect(page.getByRole("button", { name: "Add event", exact: true })).toBeFocused();
});
