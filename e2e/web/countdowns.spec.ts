import { asked, captureBack, measure } from "../support/discard-question.ts";
import { settledSheet } from "../support/settled-sheet.ts";
import { devices, expect } from "@playwright/test";
import { Countdown } from "../../packages/domain/src/countdowns.ts";
import { StoredEvent } from "../../packages/domain/src/calendar.ts";
import { Schema } from "effect";
import { isolatedHousehold, test as base } from "../support/isolated-household.ts";

const timeZone = "America/Los_Angeles";

const readCountdown = Schema.decodeUnknownSync(Countdown);

const readEvent = Schema.decodeUnknownSync(StoredEvent);

const test = base.extend<{ demoHousehold: string }>({
  demoHousehold: ({ page }, use) => isolatedHousehold(page, use, { demoData: true }),
});

test.use({ timezoneId: timeZone, locale: "en-US" });

test("keeps edits on Escape and shows the date correction above countdown actions @fixed-app", async ({
  page,
  emptyHousehold,
}) => {
  const { question, keep, discard } = asked(page);
  await page.setViewportSize({ width: 320, height: 500 });
  await page.goto(`${emptyHousehold}/settings?density=wall`);
  const card = page.getByRole("region", { name: "Countdowns" });
  await expect(card).toContainText("No countdowns yet.");
  const add = card.getByRole("button", { name: "Add countdown" });
  const dialog = page.getByRole("dialog", { name: "New date" });
  const name = dialog.getByLabel("Name");

  await add.tap();
  await name.fill("Family picnic");
  await settledSheet(dialog);
  const position = await measure(name);
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  await keep.tap();
  await expect(question).toHaveCount(0);
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Family picnic");
  await expect.poll(() => measure(name)).toEqual(position);
  await dialog.getByRole("button", { name: "Cancel" }).tap();
  await expect(dialog).toBeHidden();
  await expect(question).toHaveCount(0);

  await add.tap();
  const date = dialog.getByLabel("Date", { exact: true });
  await date.fill("2027-08-15");
  await page.keyboard.press("Escape");
  await expect(question).toBeVisible();
  await keep.tap();
  await expect(date).toBeFocused();
  await expect(date).toHaveValue("08/15/2027");
  await name.focus();
  await page.keyboard.press("Escape");
  await discard.tap();
  await expect(dialog).toBeHidden();
  await expect(add).toBeFocused();
  await expect(card).toContainText("No countdowns yet.");

  await add.tap();
  await name.fill("Family picnic");
  await name.fill("");
  await date.fill("2027-08-15");
  await date.fill("");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(question).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 700 });
  await page.addStyleTag({ content: "html { font-size: 24px !important; }" });
  await add.tap();
  const save = dialog.getByRole("button", { name: "Save countdown", exact: true });
  const hint = dialog.getByText("Enter a valid date (MM/DD/YYYY).", { exact: true });

  await name.fill("Birthday");
  await date.fill("08/1");
  await settledSheet(dialog);
  await expect(save).toHaveText("Save");
  await save.tap();
  await expect(date).toBeFocused();
  await expect(date).toHaveValue("08/1");
  await expect(date).toBeInViewport({ ratio: 1 });
  await expect(hint).toBeInViewport({ ratio: 1 });
  await expect(save).toBeInViewport({ ratio: 1 });
  await date.fill("2027-08-15");
  await date.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(card.getByRole("button", { name: "Edit Birthday" })).toBeVisible();
});

test.describe("countdown on Android", () => {
  test.use({ userAgent: devices["Pixel 7"].userAgent });

  test("Back asks about unsaved edits and Back again keeps the draft @fixed-app", async ({
    page,
    browserName,
    emptyHousehold,
  }) => {
    test.skip(browserName !== "chromium", "Android delivers Back through CloseWatcher.");
    const back = await captureBack(page);
    const { question } = asked(page);
    await page.setViewportSize(devices["Pixel 7"].viewport);
    await page.goto(`${emptyHousehold}/settings`);
    await page.getByRole("button", { name: "Add countdown" }).tap();
    const field = page.getByRole("dialog", { name: "New date" }).getByLabel("Name");
    await field.fill("Family picnic");
    await back();
    await expect(question).toBeVisible();
    await back();
    await expect(question).toHaveCount(0);
    await expect(field).toHaveValue("Family picnic");
    await expect(field).toBeFocused();
  });
});

test("manages past countdowns, reviews the row version, and resends unconfirmed writes @fixed-app", async ({
  page,
  request,
  emptyHousehold,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const collection = `${emptyHousehold}/api/countdowns`;
  const postBodies: Array<string | null> = [];
  const held = Promise.withResolvers<void>();

  await page.route(collection, async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();

      return;
    }

    postBodies.push(route.request().postData());

    if (postBodies.length === 1) {
      await held.promise;
      const response = await route.fetch();
      await expect(response).toBeOK();
      await route.abort();
    } else {
      await route.continue();
    }
  });

  await page.goto(`${emptyHousehold}/settings`);
  const settings = page.getByRole("region", { name: "Countdowns" });
  await expect(settings).toContainText("No countdowns yet.");
  await settings.getByRole("button", { name: "Add countdown" }).tap();
  const create = page.getByRole("dialog", { name: "New date" });
  await create.getByRole("button", { name: "Save countdown" }).tap();
  await expect(
    create.getByRole("alert").filter({ hasText: "Enter a single-line name" }),
  ).toBeVisible();
  await create.getByLabel("Name").fill("Museum day");
  await create.getByLabel("Date", { exact: true }).fill("2020-03-08");

  try {
    await create.getByRole("button", { name: "Save countdown" }).tap();
    await expect(create.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(create).toBeVisible();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  } finally {
    held.resolve();
  }

  await expect(create.getByRole("alert")).toContainText("didn’t confirm");
  await expect(create.getByLabel("Name")).toBeDisabled();
  await create.getByRole("button", { name: "Close" }).tap();
  const unconfirmed = asked(page, "close");
  await expect(unconfirmed.question).toContainText("Your changes may already be saved.");
  await unconfirmed.keep.tap();
  await expect(create.getByLabel("Name")).toHaveValue("Museum day");
  await create.getByRole("button", { name: "Retry save" }).tap();
  await expect(create).toBeHidden();
  expect(postBodies).toHaveLength(2);
  expect(postBodies[1]).toBe(postBodies[0]);
  await expect(settings.getByRole("listitem")).toHaveCount(1);

  const list = await request.get(collection);
  await expect(list).toBeOK();
  const [row] = Schema.decodeUnknownSync(Schema.Array(Countdown))(await list.json());

  if (row === undefined) throw new Error("Expected the countdown saved in Settings");

  const item = `${collection}/${row.id}`;

  await settings.getByRole("button", { name: "Edit Museum day" }).tap();
  const editor = page.getByRole("dialog", { name: "Edit date" });
  await editor.getByLabel("Name").fill("Our museum day");
  await page.keyboard.press("Escape");
  await asked(page).keep.tap();
  await expect(editor.getByLabel("Name")).toBeFocused();
  await editor.getByLabel("Name").fill("Museum day");
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await settings.getByRole("button", { name: "Edit Museum day" }).tap();
  await editor.getByLabel("Name").fill("Our museum day");

  const remote = await request.put(item, {
    data: { name: "Family museum day", date: "2020-03-09", version: row.version },
  });

  await expect(remote).toBeOK();
  await editor.getByRole("button", { name: "Save countdown" }).tap();
  await expect(editor.getByRole("alert")).toContainText("changed on another device");
  await expect(editor.getByText("Family museum day", { exact: true })).toBeVisible();
  await expect(editor.getByText("Monday, March 9, 2020")).toBeVisible();
  await expect(editor.getByLabel("Name")).toHaveValue("Our museum day");
  await editor.getByRole("button", { name: "Keep editing my draft" }).tap();

  const reviewed = await request.get(item);
  await expect(reviewed).toBeOK();
  expect(readCountdown(await reviewed.json()).name).toBe("Family museum day");

  const putBodies: Array<string | null> = [];
  const deleteUrls: Array<string> = [];

  await page.route(`${item}**`, async (route) => {
    const method = route.request().method();

    if (method === "PUT") putBodies.push(route.request().postData());

    if (method === "DELETE") deleteUrls.push(route.request().url());

    if (
      (method === "PUT" && putBodies.length === 1) ||
      (method === "DELETE" && deleteUrls.length === 2)
    ) {
      const response = await route.fetch();
      await expect(response).toBeOK();
      await route.abort();
    } else {
      await route.continue();
    }
  });

  await editor.getByRole("button", { name: "Save countdown" }).tap();
  await editor.getByRole("button", { name: "Retry save" }).tap();
  await expect(editor).toBeHidden();
  expect(putBodies).toHaveLength(2);
  expect(putBodies[1]).toBe(putBodies[0]);

  const remove = settings.getByRole("button", { name: "Delete Our museum day" });
  await remove.tap();
  const confirmation = page.getByRole("dialog", { name: "Delete date?" });
  await expect(confirmation).toContainText("Permanently delete Our museum day");
  await expect(confirmation.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(confirmation.getByRole("button", { name: "Cancel" })).toHaveAccessibleDescription(
    /^Permanently delete Our museum day on /u,
  );
  await confirmation.getByRole("button", { name: "Cancel" }).tap();
  await expect(confirmation).toBeHidden();
  expect(deleteUrls).toEqual([]);
  await remove.tap();

  const beforeDelete = await request.get(item);
  await expect(beforeDelete).toBeOK();
  const current = readCountdown(await beforeDelete.json());

  const changed = await request.put(item, {
    data: { name: "Updated museum day", date: current.date, version: current.version },
  });

  await expect(changed).toBeOK();

  await confirmation.getByRole("button", { name: "Delete countdown", exact: true }).tap();
  await expect(confirmation.getByRole("alert")).toContainText("changed on another device");
  await expect(confirmation.getByText("Updated museum day", { exact: true })).toBeVisible();
  await confirmation.getByRole("button", { name: "Review this countdown" }).tap();
  await expect(confirmation).toContainText("Permanently delete Updated museum day");
  await expect(await request.get(item)).toBeOK();

  await confirmation.getByRole("button", { name: "Delete countdown", exact: true }).tap();
  await confirmation.getByRole("button", { name: "Retry delete" }).tap();
  await expect(confirmation).toBeHidden();
  await expect(settings.getByRole("button", { name: "Add countdown" })).toBeFocused();
  expect(deleteUrls).toHaveLength(3);
  expect(deleteUrls[2]).toBe(deleteUrls[1]);
  expect(deleteUrls[1]).not.toBe(deleteUrls[0]);
  await expect(settings).toContainText("No countdowns yet.");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
});

test("keeps the card and dims its row buttons when a refresh fails", async ({
  page,
  request,
  emptyHousehold,
}) => {
  const collection = `${emptyHousehold}/api/countdowns`;
  const data = { id: "museum", name: "Museum day", date: "2030-03-08" };
  await expect(await request.post(collection, { data })).toBeOK();
  await page.goto(`${emptyHousehold}/settings`);
  const settings = page.getByRole("region", { name: "Countdowns" });
  const edit = settings.getByRole("button", { name: "Edit Museum day" });
  await expect(edit).toBeEnabled();

  await page.route(collection, (route) => route.abort());
  const other = { id: "fair", name: "Fair", date: "2030-04-01" };
  await expect(await request.post(collection, { data: other })).toBeOK();
  await expect(edit).toBeDisabled();
  await expect(edit).toHaveAttribute("aria-haspopup", "dialog");
  await expect(settings.getByRole("button", { name: "Delete Museum day" })).toBeDisabled();
  await edit.tap({ force: true });
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.unroute(collection);
  await expect(edit).toBeEnabled({ timeout: 15_000 });
  await edit.tap();
  await expect(page.getByRole("dialog", { name: "Edit date" })).toBeVisible();
});

test("shows the nearest live countdown alongside the wall agenda and adapts to a phone", async ({
  page,
  request,
  demoHousehold,
}) => {
  const familyDinner = await request.get(
    `${demoHousehold}/api/calendars/demo-family-calendar/events/demo-family-dinner`,
  );

  await expect(familyDinner).toBeOK();

  const date = Temporal.PlainDate.from(
    readEvent(await familyDinner.json()).value.event.start.value.slice(0, 10),
  );

  const evening = date.toZonedDateTime({ timeZone, plainTime: "18:00" });
  const collection = `${demoHousehold}/api/countdowns`;

  await expect(
    await request.post(collection, {
      data: { id: "past", name: "Last fair", date: date.subtract({ days: 1 }).toString() },
    }),
  ).toBeOK();

  const initial = page.waitForEvent(
    "requestfinished",
    (read) => read.url() === collection && read.method() === "GET",
  );

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(evening.epochMilliseconds);
  await page.goto(`${demoHousehold}/today?view=by-person&density=wall`);

  const card = page.getByRole("region", { name: "Countdown", exact: true });
  const tonight = page.getByRole("link", { name: /^Tonight .* Meal planner$/ });
  await expect(tonight).toBeVisible();
  const firstRead = await (await initial).response();
  expect(await firstRead?.json()).toMatchObject([{ id: "past" }]);
  await expect(card).toHaveCount(0);

  await expect(
    await request.post(collection, {
      data: { id: "later", name: "Family trip", date: date.add({ days: 4 }).toString() },
    }),
  ).toBeOK();
  await expect(card).toContainText("Family trip");
  await expect(card).toContainText("4 days");

  const nearest = await request.post(collection, {
    data: { id: "nearest", name: "Family picnic", date: date.toString() },
  });

  await expect(nearest).toBeOK();
  await expect(card).toContainText("Family picnic");
  await expect(card).toContainText("Today");
  await expect(card).toBeInViewport({ ratio: 1 });
  await expect(tonight).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("heading", { name: "Family dinner", exact: true })).toBeInViewport({
    ratio: 1,
  });
  const illustration = page.locator('img[alt=""][aria-hidden="true"]');
  await expect(illustration).toHaveJSProperty("naturalWidth", 480);
  await expect(illustration).toBeInViewport({ ratio: 1 });

  const pending = page
    .getByRole("region", { name: "Chores" })
    .getByRole("checkbox", { checked: false });

  await expect(pending).toHaveCount(5);

  for (const chore of await pending.all()) await expect(chore).toBeInViewport({ ratio: 1 });

  const renamed = await request.put(`${collection}/nearest`, {
    data: {
      version: readCountdown(await nearest.json()).version,
      date: date.add({ days: 1 }).toString(),
      name: "P".repeat(120),
    },
  });

  await expect(renamed).toBeOK();
  await page.setViewportSize({ width: 320, height: 700 });
  await expect(card).toContainText("1 day");
  await expect(tonight).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
});

test("a countdown preserves a raw required date and refuses stale saves until corrected", async ({
  page,
  emptyHousehold,
}) => {
  await page.goto(`${emptyHousehold}/settings`);

  const add = page
    .getByRole("region", { name: "Countdowns" })
    .getByRole("button", { name: "Add countdown" });

  await add.tap();
  const dialog = page.getByRole("dialog", { name: "New date" });
  const date = dialog.getByRole("textbox", { name: "Date", exact: true });
  const save = dialog.getByRole("button", { name: "Save countdown" });
  const writes: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/api/countdowns") && req.method() === "POST") writes.push(req.method());
  });
  await dialog.getByLabel("Name").fill("Birthday");
  await date.fill("2026-12-22");
  await date.press("Tab");

  for (const text of ["08/1", "02/30/2027", "0000-08-01", ""]) {
    await date.fill(text);
    await expect(date).not.toHaveAttribute("aria-invalid", "true");
    await save.tap();
    await expect(date).toHaveValue(text);
    await expect(date).toHaveAccessibleDescription(
      text === "0000-08-01"
        ? "Enter a valid date between 01/01/0001 and 12/31/9999 (MM/DD/YYYY)."
        : "Enter a valid date (MM/DD/YYYY).",
    );
  }

  await dialog.getByRole("button", { name: "Cancel" }).tap();
  await expect(dialog).toBeHidden();
  await add.tap();
  await expect(date).toHaveValue("");
  await expect(date).not.toHaveAttribute("aria-invalid", "true");
  expect(writes).toEqual([]);
});

test("a partial date survives both discard questions and closing the picker", async ({
  page,
  emptyHousehold,
}) => {
  const data = { id: "museum", name: "Museum day", date: "2027-08-15" };
  expect((await page.request.post(emptyHousehold + "/api/countdowns", { data })).ok()).toBe(true);
  await page.goto(emptyHousehold + "/settings");
  const { question, keep, discard } = asked(page);
  const edit = page.getByRole("button", { name: "Edit Museum day", exact: true });
  const dialog = page.getByRole("dialog", { name: "Edit date" });
  const date = dialog.getByLabel("Date", { exact: true });
  const picker = dialog.getByRole("button", { name: "Choose date for Date" });
  await edit.tap();
  await date.fill("08/1");
  await date.press("ArrowLeft");
  await date.press("Escape");
  await expect(keep).toBeFocused();
  await keep.tap();
  await expect(date).toBeFocused();
  await expect(date).toHaveValue("08/1");
  await expect.poll(() => date.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(3);
  await date.press("Escape");
  await keep.tap();
  await expect(date).toHaveValue("08/1");
  await picker.tap();
  await expect(picker).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(picker).toBeFocused();
  await expect(date).toHaveValue("08/1");
  await expect(question).toHaveCount(0);
  await page.keyboard.press("Escape");
  await discard.tap();
  await expect(dialog).toHaveCount(0);
  await edit.tap();
  await expect(date).toHaveValue("08/15/2027");
  await date.fill("08/19/2027");
  await date.press("Tab");
  await date.fill("08/15/2027");
  await date.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(question).toHaveCount(0);
});
