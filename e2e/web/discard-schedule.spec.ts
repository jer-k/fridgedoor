import AxeBuilder from "@axe-core/playwright";
import { devices, expect, type Page } from "@playwright/test";
import { Schema } from "effect";
import { ZonedValue } from "../../packages/calendar/src/model-entry.ts";
import { InvalidCalendarRequest, StoredEvent } from "../../packages/domain/src/calendar.ts";
import { asked, captureBack, tapOutside } from "../support/discard-question.ts";
import { test as base } from "../support/isolated-household.ts";
import { pickOption, pickTime, timeBox } from "../support/pick-controls.ts";
import { settledSheet } from "../support/settled-sheet.ts";

const timeZone = "UTC";

const day = "2026-12-08";

const nextDay = "2026-12-09";

const title = "Pottery class";

const eventName = /, Pottery class$/u;

const zoned = (value: string) => ZonedValue.make({ value, timeZone });

const test = base.extend<{
  schedule: { pageUrl: string; eventUrl: string; original: typeof StoredEvent.Type };
}>({
  schedule: async ({ request, emptyHousehold }, use, { project }) => {
    const calendars = `${emptyHousehold}/api/calendars`;
    const events = `${calendars}/home/events`;
    const density = project.name.includes("wall") ? "&density=wall" : "";

    await expect(
      await request.post(calendars, {
        data: {
          value: { id: "home", name: "Home", colour: "#27634c", timeZone },
          ownerId: null,
          source: "local",
        },
      }),
    ).toBeOK();

    const created = await request.post(events, {
      data: {
        event: {
          uid: "pottery-class",
          calendarId: "home",
          title,
          start: zoned(`${day}T09:00:00`),
          end: zoned(`${day}T10:00:00`),
        },
        overrides: [],
      },
    });

    await expect(created).toBeOK();
    await use({
      pageUrl: `${emptyHousehold}/calendar?date=${day}&calendarView=day${density}`,
      eventUrl: `${events}/pottery-class`,
      original: Schema.decodeUnknownSync(StoredEvent)(await created.json()),
    });
  },
});

test.use({ timezoneId: timeZone, locale: "en-US" });

function review(page: Page) {
  const dialog = page.getByRole("dialog", { name: /^(Move|Resize) event$/u });

  return {
    dialog,
    event: page.getByRole("button", { name: eventName }),
    change: dialog.getByRole("combobox", { name: "Change" }),
    date: dialog.getByLabel(/^New (start|end) date$/u),
    time: timeBox(dialog, /^New (start|end) time/u),
    cancel: dialog.getByRole("button", { name: "Cancel" }),
    save: dialog.getByRole("button", { name: "Save change" }),
  };
}

/** Opens the dialog from the event's details, as a touch screen does. */
async function open(page: Page) {
  const { dialog, event } = review(page);
  await event.tap();
  await page
    .getByRole("dialog", { name: title, exact: true })
    .getByRole("button", { name: "Move or resize" })
    .tap();
  await expect(
    dialog.getByRole("status").filter({ hasText: "Choose a different time or day." }),
  ).toBeVisible();
  await settledSheet(dialog);
}

async function axe(page: Page, only?: string) {
  const builder = new AxeBuilder({ page });
  const results = await (only === undefined ? builder : builder.include(only)).analyze();

  expect(results.violations).toEqual([]);
}

test("asks before Escape loses a new time @phone @tablet @landscape", async ({
  page,
  request,
  browserName,
  schedule,
}) => {
  const { dialog, event, change, date, time } = review(page);
  const { question, keep, discard } = asked(page);
  await page.goto(schedule.pageUrl);

  await open(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(event).toBeFocused();

  await open(page);
  await axe(page);

  for (const [name, field, make] of [
    ["the time", time, () => pickTime(time, "11:30 AM")],
    ["the day", date, () => date.fill(nextDay)],
    ["move or resize", change, () => pickOption(change, "Resize from end")],
  ] as const) {
    await test.step(name, async () => {
      await make();
      await field.focus();
      await page.keyboard.press("Escape");
      await expect(keep).toBeFocused();
      await expect(question).toContainText("You’ll lose what you changed.");
      await keep.tap();
      await expect(question).toHaveCount(0);
      await expect(field).toBeFocused();
    });
  }

  await expect(change).toHaveText("Resize from end");
  await tapOutside(page, dialog);
  await expect(question).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  await settledSheet(question);
  await axe(page, "[role=alertdialog]");

  if (browserName === "chromium") {
    await tapOutside(page, question);
    await expect(question).toBeVisible();
  }

  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  await discard.tap();
  await expect(dialog).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(event).toBeFocused();

  await open(page);
  await expect(time).toHaveText("9:00 AM");
  expect(await (await request.get(schedule.eventUrl)).json()).toMatchObject({
    version: schedule.original.version,
  });
});

test("Cancel closes without asking after a new time @phone @tablet @landscape", async ({
  page,
  request,
  schedule,
}) => {
  const { dialog, event, time, cancel } = review(page);
  const { question } = asked(page);
  await page.goto(schedule.pageUrl);

  await open(page);
  await pickTime(time, "11:30 AM");
  await cancel.tap();
  await expect(dialog).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(event).toBeFocused();
  expect(await (await request.get(schedule.eventUrl)).json()).toMatchObject({
    version: schedule.original.version,
  });
});

test("closes right after a drag, and asks only once the dragged time is changed @phone @tablet @landscape", async ({
  page,
  schedule,
}) => {
  const { dialog, event, time } = review(page);
  const { question, keep, discard } = asked(page);
  await page.goto(schedule.pageUrl);
  const grid = page.getByRole("region", { name: "Calendar schedule", exact: true });
  await expect.poll(() => grid.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  const drag = async () => {
    await event.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const box = await event.boundingBox();

    if (box === null) throw new Error("Expected the event");

    const x = box.x + 14;
    const y = box.y + 8;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 60, { steps: 5 });
    await page.mouse.up();
    await expect(time).not.toHaveText("9:00 AM");
    await expect(dialog.getByRole("button", { name: "Save change" })).toBeEnabled();
  };

  await drag();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(event).toBeFocused();

  await drag();
  await pickTime(time, "11:30 AM");
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  await discard.tap();
  await expect(dialog).toHaveCount(0);
  await expect(event).toBeFocused();
});

test("waits for a save, asks after one that can be tried again, and not after an unconfirmed one @phone", async ({
  page,
  schedule,
}) => {
  const { dialog, time, save } = review(page);
  const { question, keep, discard } = asked(page);
  const release = Promise.withResolvers<void>();
  let refuse = true;
  await page.route(schedule.eventUrl, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();

    if (refuse) {
      return route.fulfill({ status: 400, json: new InvalidCalendarRequest({ message: "No." }) });
    }

    await release.promise;
    await route.abort();
  });
  await page.goto(schedule.pageUrl);

  await open(page);
  await pickTime(time, "11:30 AM");
  await save.tap();
  await expect(dialog.getByRole("alert")).toContainText("This schedule is invalid");
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  await keep.tap();
  await expect(question).toHaveCount(0);

  refuse = false;
  await pickTime(time, "12:00 PM");
  await save.tap();
  await expect(save).toHaveAttribute("aria-busy", "true");
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(dialog).toBeVisible();

  release.resolve();
  const unconfirmed = page.getByRole("dialog", { name: "Save unconfirmed" });
  await expect(unconfirmed).toBeVisible();
  await expect(unconfirmed.getByRole("combobox")).toHaveCount(0);
  await expect(unconfirmed.getByRole("button")).toHaveText(["Close"]);
  await page.keyboard.press("Escape");
  await expect(unconfirmed).toHaveCount(0);
  await expect(discard).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("closes without asking once the schedule is saved @phone", async ({ page, schedule }) => {
  const { time, save } = review(page);
  const { question } = asked(page);
  await page.goto(schedule.pageUrl);

  await open(page);
  await pickTime(time, "11:30 AM");
  await save.tap();
  const saved = page.getByRole("dialog", { name: "Schedule saved" });
  await expect(saved.getByRole("button", { name: "Undo" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(saved).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("puts the question away when the event changes or is deleted elsewhere @phone", async ({
  page,
  request,
  schedule,
}) => {
  const { dialog, time } = review(page);
  const { question, keep } = asked(page);
  await page.goto(schedule.pageUrl);

  await open(page);
  await pickTime(time, "11:30 AM");
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();

  const moved = await request.put(schedule.eventUrl, {
    data: {
      ...schedule.original,
      value: {
        ...schedule.original.value,
        event: { ...schedule.original.value.event, location: "New studio" },
      },
    },
  });

  await expect(moved).toBeOK();
  await expect(question).toHaveCount(0);
  await expect(dialog.getByRole("alert")).toContainText("event or its checklist changed");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await open(page);
  await pickTime(time, "12:00 PM");
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  const latest = Schema.decodeUnknownSync(StoredEvent)(await moved.json());
  await expect(
    await request.delete(schedule.eventUrl, { params: { version: latest.version } }),
  ).toBeOK();
  await expect(question).toHaveCount(0);
  await expect(dialog.getByRole("alert")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test.describe("Android", () => {
  test.use({ userAgent: devices["Pixel 7"].userAgent });

  test("Back asks before losing a new time, and Back again keeps editing @phone", async ({
    page,
    browserName,
    schedule,
  }) => {
    test.skip(browserName !== "chromium", "Android's Back reaches the page through CloseWatcher.");
    const { dialog, time } = review(page);
    const { question, keep, discard } = asked(page);
    const back = await captureBack(page);
    await page.goto(schedule.pageUrl);

    await open(page);
    await back();
    await expect(dialog).toHaveCount(0);

    await open(page);
    await pickTime(time, "11:30 AM");
    await back();
    await expect(keep).toBeFocused();
    await back();
    await expect(question).toHaveCount(0);
    await expect(time).toHaveText("11:30 AM");
    await back();
    await discard.tap();
    await expect(dialog).toHaveCount(0);
  });
});
