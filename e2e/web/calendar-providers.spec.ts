import { expect, type APIRequestContext, type APIResponse, type Page } from "@playwright/test";
import { Schema } from "effect";
import { setTimeout as delay } from "node:timers/promises";
import { DateValue, Occurrence, ZonedValue } from "../../packages/calendar/src/model-entry.ts";
import {
  ReadOnlyCalendar,
  GoogleWriteUnconfirmed,
  type GoogleUpdate,
  StoredCalendar,
  StoredEvent,
  type CalendarWrite,
} from "../../packages/domain/src/calendar.ts";
import { CalDavAccount, CalDavCalendar } from "../../packages/domain/src/caldav.ts";
import { GoogleAccount, GoogleCalendarEntry } from "../../packages/domain/src/google.ts";
import {
  caldavUsername,
  icsFeedUrl,
  movedDay,
  nextDay,
  providers,
  remoteCalDavHref,
  type Provider,
  remoteGoogleId,
  secondGoogleId,
  timeZone,
  titles,
} from "../../apps/server/test/calendar-harness/scenario.ts";
import { test, type Harness } from "../support/calendar-harness.ts";
import { asked } from "../support/discard-question.ts";
import { pickOption, pickTime, timeBox } from "../support/pick-controls.ts";
import { settledSheet } from "../support/settled-sheet.ts";

const Occurrences = Schema.Array(Occurrence);

const Events = Schema.Array(StoredEvent);

const GoogleCalendars = Schema.Array(GoogleCalendarEntry);

async function json<A>(response: APIResponse, schema: Schema.Decoder<A>, status = 200) {
  expect(response.status()).toBe(status);

  return Schema.decodeUnknownSync(schema)(await response.json());
}

const eventButton = (page: Page, title: string) => page.getByRole("button", { name: title });

async function connect(
  request: APIRequestContext,
  origin: string,
  provider: Provider,
  credential: string | undefined,
): Promise<Pick<CalendarWrite, "source" | "url" | "google" | "caldav">> {
  if (provider === "ics") return { source: "ics", url: icsFeedUrl };

  if (credential === undefined) throw new Error("Missing synthetic provider credential");

  const accounts = `${origin}/api/${provider}/accounts`;

  if (provider === "google") {
    const account = await json(
      await request.post(accounts, { data: { refreshToken: credential } }),
      GoogleAccount,
      201,
    );

    const discovered = await json(
      await request.get(`${accounts}/${account.id}/calendars`),
      GoogleCalendars,
    );

    expect(discovered.map(({ id }) => id)).toEqual([remoteGoogleId]);

    return { source: "google", google: { accountId: account.id, calendarId: remoteGoogleId } };
  }

  const account = await json(
    await request.post(accounts, {
      data: { kind: "icloud", username: caldavUsername, password: credential },
    }),
    CalDavAccount,
    201,
  );

  const discovered = await json(
    await request.get(`${accounts}/${account.id}/calendars`),
    Schema.Array(CalDavCalendar),
  );

  expect(discovered.map(({ href }) => href)).toEqual([remoteCalDavHref]);

  return { source: "caldav", caldav: { accountId: account.id, href: remoteCalDavHref } };
}

for (const source of providers) {
  test.describe(source, () => {
    test.use({ provider: source });

    test("syncs a read-only calendar across two browser contexts", async ({
      browser,
      calendarHarness,
      request,
    }, { project }) => {
      const { origin, credential } = calendarHarness;
      const link = await connect(request, origin, source, credential);
      const calendars = `${origin}/api/calendars`;
      const id = "provider-fixture";
      const calendar = `${calendars}/${id}`;
      const events = `${calendar}/events`;

      const payload = {
        ...link,
        ownerId: null,
        value: { id, name: "Provider fixture", colour: "#27634c", timeZone },
        enabled: false,
      };

      const linked = await json(
        await request.post(calendars, { data: payload }),
        StoredCalendar,
        201,
      );

      expect(linked.sync).toMatchObject({ enabled: false, lastError: null });
      expect(linked.sync?.lastSyncAt).toEqual(expect.any(String));
      const initial = await json(await request.get(events), Events);
      expect(initial.map(({ value }) => value.event.title).sort()).toEqual(
        [titles.removed, titles.series].sort(),
      );

      const browserOptions = {
        viewport: project.use.viewport ?? null,
        hasTouch: true,
        locale: "en-US",
        timezoneId: timeZone,
        serviceWorkers: "block" as const,
      };

      const first = await browser.newContext(browserOptions);

      try {
        const second = await browser.newContext(browserOptions);

        try {
          for (const context of [first, second]) {
            await context.route("**/*", (route) =>
              new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
            );
          }

          const operator = await first.newPage();
          const peer = await second.newPage();
          const url = `${origin}/calendar?date=${movedDay}&calendarView=agenda`;
          await Promise.all(
            [operator, peer].map(async (page) => {
              const subscribed = page.waitForResponse(
                (response) => response.url() === `${origin}/api/changes` && response.ok(),
              );

              await page.goto(url);
              await subscribed;
            }),
          );

          for (const page of [operator, peer]) {
            await expect(eventButton(page, titles.removed)).toBeVisible();
            await expect(eventButton(page, titles.series)).toBeVisible();
          }

          await calendarHarness.apply("change");
          await json(await request.post(`${calendar}/refresh`), StoredCalendar);

          for (const page of [operator, peer]) {
            await expect(eventButton(page, titles.added)).toBeVisible();
            await expect(eventButton(page, titles.moved)).toBeVisible();
            await expect(eventButton(page, titles.removed)).toHaveCount(0);
          }

          await calendarHarness.apply("revise");
          await json(await request.post(`${calendar}/refresh`), StoredCalendar);

          for (const page of [operator, peer]) {
            await expect(eventButton(page, titles.revised)).toBeVisible();
            await expect(eventButton(page, titles.added)).toHaveCount(0);
          }

          await eventButton(operator, titles.moved).click();
          const details = operator.getByRole("dialog", { name: titles.moved });
          await expect(details).toBeVisible();
          await expect(details.getByRole("button", { name: "Edit event" })).toHaveCount(0);
        } finally {
          await second.close();
        }
      } finally {
        await first.close();
      }

      const changed = await json(await request.get(events), Events);
      expect(changed.map(({ value }) => value.event.title).sort()).toEqual(
        [titles.revised, titles.series].sort(),
      );

      const series = changed.find(({ value }) => value.event.uid === "rehearsal");

      if (!series) throw new Error("The imported rehearsal series is missing");
      expect(series.value.overrides).toHaveLength(2);
      expect(series.version).not.toBe(
        initial.find(({ value }) => value.event.uid === "rehearsal")?.version,
      );

      const occurrences = await json(
        await request.get(`${origin}/api/occurrences`, {
          params: {
            from: "2026-03-01T00:00:00Z",
            to: "2026-03-23T00:00:00Z",
            timeZone,
            calendars: id,
          },
        }),
        Occurrences,
      );

      const rehearsals = occurrences.filter(({ uid }) => uid === "rehearsal");
      expect(rehearsals).toMatchObject([
        { startInstant: "2026-03-01T16:00:00Z", overridden: false },
        { startInstant: "2026-03-08T17:00:00Z", overridden: true },
        { startInstant: "2026-03-22T15:00:00Z", overridden: false },
      ]);

      const refresh = () => request.post(`${calendar}/refresh`);

      for (const _ of [1, 2]) {
        await json(await refresh(), StoredCalendar);
        expect(await json(await request.get(events), Events)).toEqual(changed);
      }

      if (source === "ics") {
        expect(await calendarHarness.readValidators()).toEqual(['"revised"', '"revised"']);
      }

      const readOnly = new ReadOnlyCalendar({ id });
      const storedBeforeRejections = await json(await request.get(calendar), StoredCalendar);
      const seriesUrl = `${events}/rehearsal`;

      for (const response of [
        await request.post(events, { data: series.value }),
        await request.put(seriesUrl, { data: series }),
        await request.delete(seriesUrl, { params: { version: series.version } }),
        await request.post(`${calendar}/import`, {
          headers: { "content-type": "text/calendar" },
          params: { version: storedBeforeRejections.version },
          data: "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n",
        }),
      ]) {
        expect(await json(response, ReadOnlyCalendar, 403)).toEqual(readOnly);
      }

      await calendarHarness.apply("fail");
      expect((await refresh()).status()).toBe(422);
      const failed = await json(await request.get(calendar), StoredCalendar);

      expect(failed.sync).toMatchObject({
        lastError: expect.any(String),
        lastSyncAt: storedBeforeRejections.sync?.lastSyncAt,
      });
      expect(await json(await request.get(events), Events)).toEqual(changed);

      await calendarHarness.apply("recover");
      const recovered = await json(await refresh(), StoredCalendar);
      expect(recovered.sync?.lastError).toBeNull();
      expect(await json(await request.get(events), Events)).toEqual(changed);

      await json(
        await request.put(calendar, {
          data: { ...payload, version: recovered.version, enabled: true, pollIntervalSeconds: 1 },
        }),
        StoredCalendar,
      );
      await calendarHarness.restart();
      const restartedEvents = `${calendarHarness.origin}/api/calendars/${id}/events`;
      expect(await json(await request.get(restartedEvents), Events)).toEqual(changed);
      await calendarHarness.apply("schedule");
      await expect
        .poll(async () => {
          const stored = await json(await request.get(restartedEvents), Events);

          return stored.map(({ value }) => value.event.title);
        })
        .toContain(titles.scheduled);
    });
  });
}

async function googleLink(calendarHarness: Harness, request: APIRequestContext) {
  const { origin, credential } = calendarHarness;
  const link = await connect(request, origin, "google", credential);
  const id = "google-outbound";

  const linked = await json(
    await request.post(`${origin}/api/calendars`, {
      data: {
        ...link,
        ownerId: null,
        enabled: false,
        value: { id, name: "Test schedule", colour: "#27634c", timeZone },
      },
    }),
    StoredCalendar,
    201,
  );

  const calendar = () => `${calendarHarness.origin}/api/calendars/${id}`;

  const [account] = await json(
    await request.get(origin + "/api/google/accounts"),
    Schema.Array(GoogleAccount),
  );

  if (!account || !linked.googleLinkId) throw new Error("Missing test link");

  const pin = {
    calendarId: id,
    linkId: linked.googleLinkId,
    remoteId: remoteGoogleId,
    accountId: account.id,
    accountUpdatedAt: account.updatedAt,
  };

  return { calendar, pin };
}

async function studio(calendarHarness: Harness, request: APIRequestContext, repeating: boolean) {
  const { calendar, pin } = await googleLink(calendarHarness, request);
  await calendarHarness.pinGoogle(pin);
  const title = "Open studio";

  const original = await json(
    await request.post(calendar() + "/google-events", {
      data: {
        linkId: pin.linkId,
        requestId: "6f02b9cf-5a5d-49b2-9958-ef4a3f8226bd",
        event: {
          title,
          start: ZonedValue.make({ value: movedDay + "T13:30:00", timeZone }),
          end: ZonedValue.make({ value: movedDay + "T14:30:00", timeZone }),
          ...(repeating && { rrule: { freq: "DAILY" } }),
        },
      },
    }),
    StoredEvent,
  );

  return { calendar, original };
}

test.describe("Google writes", () => {
  test.use({ provider: "google", timezoneId: timeZone, serviceWorkers: "block" });

  test("receives a scheduled Google change in an open Agenda after restart without manual refresh", async ({
    calendarHarness,
    request,
    page,
  }) => {
    const { pin, calendar } = await googleLink(calendarHarness, request);
    const linked = await json(await request.get(calendar()), StoredCalendar);
    await json(
      await request.put(calendar(), {
        data: {
          version: linked.version,
          value: linked.value,
          source: "google",
          ownerId: null,
          enabled: true,
          pollIntervalSeconds: 1,
          google: { accountId: pin.accountId, calendarId: pin.remoteId },
        },
      }),
      StoredCalendar,
    );
    await calendarHarness.restart();
    const { origin } = calendarHarness;
    const manual: string[] = [];
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());

      if (url.pathname.endsWith("/refresh")) manual.push(url.pathname);

      return url.origin === origin ? route.continue() : route.abort();
    });

    const stream = page.waitForResponse(
      (response) => response.url() === origin + "/api/changes" && response.ok(),
    );

    await page.goto(origin + "/calendar?calendarView=agenda&date=" + movedDay);
    await stream;
    await expect(eventButton(page, titles.series)).toBeVisible();
    await expect(eventButton(page, titles.scheduled)).toHaveCount(0);
    await calendarHarness.apply("schedule");
    await expect(eventButton(page, titles.scheduled)).toBeVisible();
    expect(manual).toEqual([]);
    expect((await calendarHarness.inventory()).attempts).toBe(0);
  });

  test("requires a fresh confirmation after held Enter on a Google grant", async ({
    calendarHarness,
    request,
    page,
  }) => {
    const { origin } = calendarHarness;
    await googleLink(calendarHarness, request);
    await page.context().setHTTPCredentials({
      username: "admin@example.test",
      password: "synthetic:pass word",
      origin,
    });
    const changes: string[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/api/admin") || r.url().endsWith("/google-writes"))
        changes.push(r.method());
    });
    await page.goto(origin + "/settings");
    const allow = page.getByRole("button", { name: "Allow Google writes" });
    const confirm = page.getByRole("button", { name: "Confirm as admin" });
    await expect(allow).toBeVisible();
    await page.getByRole("button", { name: "Add calendar", exact: true }).press("Tab");
    await expect(allow).toBeFocused();
    await page.keyboard.down("Enter");
    await expect(confirm).toBeFocused();
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await expect(confirm).toBeEnabled();
    await expect(page.getByRole("status").filter({ hasText: "Review this change" })).toBeVisible();
    expect(changes).toEqual([]);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Turn off Google writes" })).toBeFocused();
    expect(changes).toEqual(["GET", "PUT"]);
  });

  test("warns that closing an unconfirmed save gives up the retry, until the question is gone", async ({
    calendarHarness,
    request,
    page,
  }) => {
    await studio(calendarHarness, request, false);
    await page.goto(calendarHarness.origin + "/calendar?calendarView=agenda&date=" + movedDay);
    await page.getByRole("button", { name: /Open studio/u }).click();
    await page.getByRole("button", { name: "Edit event", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Edit event" });
    await settledSheet(sheet);
    const title = sheet.getByRole("textbox", { name: "Title" });
    await title.fill("Open studio evening");
    await calendarHarness.apply("lose-write");
    await sheet.getByRole("button", { name: "Save to Google" }).click();
    await expect(sheet.getByRole("button", { name: "Retry Google save" })).toBeEnabled();

    const { question, keep, close } = asked(page, "close");
    const warning = "Your changes may already be saved. You won’t be able to retry after closing.";

    const lines = () =>
      question.evaluate(
        (element) =>
          new Promise<Array<string>>((resolve) => {
            const seen = new Set<string>();

            const read = () => {
              if (!element.isConnected) return resolve([...seen]);
              seen.add(element.querySelector("p")?.textContent ?? "");
              requestAnimationFrame(read);
            };

            read();
          }),
      );

    for (const answer of [keep, close]) {
      await page.keyboard.press("Escape");
      await settledSheet(question);
      const shown = lines();
      await answer.click();
      expect(await shown).toEqual([warning]);
    }

    await expect(sheet).toHaveCount(0);
  });

  test("offers the deletion again after an unconfirmed one that never landed", async ({
    calendarHarness,
    request,
    page,
  }) => {
    await studio(calendarHarness, request, false);
    const before = (await calendarHarness.inventory()).committed;
    await page.route(/\/google-events\//u, (route) => route.abort(), { times: 1 });
    await page.goto(calendarHarness.origin + "/calendar?calendarView=agenda&date=" + movedDay);
    const event = page.getByRole("button", { name: /Open studio/u });
    const sheet = page.getByRole("dialog", { name: "Edit event" });
    const removal = page.getByRole("alertdialog", { name: "Delete from Google?" });

    const remove = async () => {
      await event.click();
      await page.getByRole("button", { name: "Edit event", exact: true }).click();
      await settledSheet(sheet);
      await sheet.getByRole("button", { name: "Delete from Google" }).click();
      await removal.getByRole("button", { name: "Delete from Google" }).click();
    };

    await remove();
    await expect(removal.getByRole("alert")).toContainText("Google deletion unconfirmed");
    expect((await calendarHarness.inventory()).committed).toBe(before);
    await removal.getByRole("button", { name: "Back to edit" }).click();
    await expect(removal).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(asked(page).question).toHaveCount(0);

    await remove();
    await expect(sheet).toHaveCount(0);
    await expect(event).toHaveCount(0);
    expect((await calendarHarness.inventory()).committed).toBe(before + 1);
  });

  test("lets a slow Google resize settle and keeps a lost reply unconfirmed", async ({
    calendarHarness,
    request,
    page,
  }) => {
    const { calendar } = await studio(calendarHarness, request, true);
    await page.goto(calendarHarness.origin + "/calendar?calendarView=day&date=" + movedDay);

    const edit = async (time: string) => {
      await page.getByRole("button", { name: /, Open studio$/u }).press("Enter");
      await page.getByRole("button", { name: "Move or resize", exact: true }).press("Enter");
      await settledSheet(page.getByRole("dialog", { name: "Move event" }));
      await pickOption(page.getByRole("combobox", { name: "Change" }), "Resize from end");
      const review = page.getByRole("dialog", { name: "Resize event" });
      await pickTime(timeBox(review, "New end time"), time);
      const save = review.getByRole("button", { name: "Save change" });
      await expect(save).toBeEnabled();

      return save;
    };

    const save = await edit("6:15 PM");
    const gate = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    await page.route(
      calendar() + "/google-events/*",
      async (route) => {
        held.resolve();
        await gate.promise;
        await route.continue();
      },
      { times: 1 },
    );

    try {
      await save.press("Enter");
      await held.promise;
      const beyondLocalSaveTimeout = 11_000;
      await delay(beyondLocalSaveTimeout);
      const saving = page.getByRole("button", { name: "Save change" });
      await expect(saving).toHaveAttribute("aria-busy", "true");
      await expect(saving).toBeDisabled();
    } finally {
      gate.resolve();
    }

    const done = page.getByRole("dialog", { name: "Schedule saved" });
    await expect(done).toBeVisible();
    await done.getByRole("button", { name: "Done" }).press("Enter");
    await expect(
      page.getByRole("heading", { name: "Calendar", level: 1, exact: true }),
    ).toBeFocused();
    const again = await edit("6:30 PM");
    await calendarHarness.apply("fail-token");
    await again.press("Enter");
    await expect(page.getByRole("alert")).toContainText("Couldn’t publish to Google");
    expect((await calendarHarness.inventory()).committed).toBe(2);
    await calendarHarness.apply("lose-write");
    await expect(again).toBeEnabled();
    await again.press("Enter");
    await expect(page.getByRole("alert")).toContainText("check Google Calendar");
    await expect(page.getByRole("button", { name: "Save change" })).toHaveCount(0);
    expect((await calendarHarness.inventory()).committed).toBe(3);
  });

  test("approves two secondary links and changes only the chosen Google series or instance", async ({
    calendarHarness,
    request,
    page,
    browser,
  }) => {
    const { origin } = calendarHarness;
    const { pin, calendar } = await googleLink(calendarHarness, request);
    await calendarHarness.apply("secondary");
    const second = origin + "/api/calendars/lessons";
    await json(
      await request.post(origin + "/api/calendars", {
        data: {
          source: "google",
          google: { accountId: pin.accountId, calendarId: secondGoogleId },
          value: { id: "lessons", name: "Test schedule", colour: "#962545", timeZone },
          ownerId: null,
          enabled: false,
        },
      }),
      StoredCalendar,
      201,
    );

    const operator = await browser.newPage({
      timezoneId: timeZone,
      serviceWorkers: "block",
      httpCredentials: { username: "admin@example.test", password: "synthetic:pass word", origin },
    });

    try {
      const agenda = origin + "/calendar?calendarView=agenda&date=" + movedDay;
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const title = page.getByLabel("Title", { exact: true });
      const scope = page.getByRole("combobox", { name: "Apply changes to" });

      const edit = async (name: string) => {
        await eventButton(page, name).click();
        await button("Edit event").click();
        await settledSheet(page.getByRole("dialog", { name: "Edit event" }));
      };

      const calendarRow = (remoteId: string) =>
        operator
          .getByRole("listitem")
          .filter({ has: operator.getByText(remoteId, { exact: true }) });

      const change = async (remoteId: string, enabled: boolean) => {
        const row = calendarRow(remoteId);
        const action = enabled ? "Allow Google writes" : "Turn off Google writes";
        await row.getByRole("button", { name: action }).click();
        const confirm = row.getByRole("button", { name: "Confirm as admin" });
        await expect(confirm).toBeVisible();

        const lines = await confirm.evaluate((button) => {
          const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
          const tops = new Set<number>();

          for (let text = walker.nextNode(); text; text = walker.nextNode()) {
            const range = document.createRange();
            range.selectNodeContents(text);

            for (const rect of range.getClientRects()) tops.add(rect.top);
          }

          return tops.size;
        });

        expect(lines).toBeLessThanOrEqual(3);
        await confirm.press("Enter");
        await expect(
          row.getByRole("button", {
            name: enabled ? "Turn off Google writes" : "Allow Google writes",
          }),
        ).toBeFocused();
      };

      const ready = page.waitForResponse((r) => r.url() === origin + "/api/changes" && r.ok());
      await page.goto(agenda);
      await ready;
      await expect(eventButton(page, titles.series)).toBeVisible();
      await expect(eventButton(page, "Add to Google")).toHaveCount(0);
      await operator.setViewportSize({ width: 320, height: 790 });
      await operator.goto(origin + "/settings?density=wall");
      await operator.addStyleTag({ content: "html { font-size:24px !important }" });
      await change(remoteGoogleId, true);
      await expect(button("Add to Google")).toBeVisible();
      await change(secondGoogleId, true);
      const addGoogle = button("Add to Google");
      await expect(addGoogle).toHaveAttribute("aria-haspopup", "menu");
      await addGoogle.press("Enter");

      const destination = page.getByRole("menuitem", {
        name: "Test schedule · " + secondGoogleId,
        exact: true,
      });

      await expect(
        page.getByRole("menuitem", { name: "Test schedule · " + remoteGoogleId, exact: true }),
      ).toBeVisible();
      const list = origin + "/api/calendars";
      await page.route(list, async (route) => {
        const response = await route.fetch();
        const items = await json(response, Schema.Array(StoredCalendar));
        await route.fulfill({
          response,
          json: items.filter((item) => item.value.id !== "lessons"),
        });
      });

      const peer = async (id: string) =>
        json(
          await request.post(list, {
            data: {
              value: { name: "Peer", id, colour: "#345678", timeZone },
              ownerId: null,
              source: "local",
            },
          }),
          StoredCalendar,
          201,
        );

      await peer("peer-a");
      await expect(addGoogle).toHaveAttribute("aria-haspopup", "dialog");
      await expect(destination).toHaveCount(0);
      await page.unroute(list);
      await peer("peer-b");
      await expect(addGoogle).toHaveAttribute("aria-haspopup", "menu");
      await expect(addGoogle).toHaveAttribute("aria-expanded", "false");
      await addGoogle.press("Enter");
      await destination.press("Enter");
      await settledSheet(page.getByRole("dialog", { name: "Add event" }));
      await expect(title).toBeFocused();
      await expect(
        page
          .getByRole("dialog")
          .getByText("Google Calendar · Test schedule · " + secondGoogleId, { exact: true }),
      ).toBeVisible();
      await title.fill("Sunday studio");
      await pickOption(page.getByRole("combobox", { name: "Repeat", exact: true }), /^Weekly on /u);
      await button("Save to Google").click();
      await expect(eventButton(page, "Sunday studio")).toBeVisible();
      await operator.goto(agenda);
      await expect(eventButton(operator, "Sunday studio")).toBeVisible();
      await edit("Sunday studio");
      await pickOption(scope, "All events");
      await button("Save to Google").click();
      await expect(page.getByRole("alert")).toContainText("Change an event detail");
      expect((await calendarHarness.inventory()).committed).toBe(1);
      await title.fill("Weekly classes");
      await button("Save to Google").click();
      await expect(eventButton(operator, "Weekly classes")).toBeVisible();
      await edit("Weekly classes");
      await pickOption(scope, "This event");
      await button("Save to Google").click();
      await expect(page.getByRole("alert")).toContainText("Change an event detail");
      expect((await calendarHarness.inventory()).committed).toBe(2);
      await title.fill("Individual class");
      await button("Save to Google").click();
      await expect(eventButton(operator, "Individual class")).toBeVisible();
      await expect(eventButton(operator, "Weekly classes")).toHaveCount(0);
      const saved = await json(await request.get(second + "/events"), Events);
      expect(saved).toHaveLength(1);
      expect(saved[0]?.value.event.title).toBe("Weekly classes");
      expect(saved[0]?.value.overrides[0]?.recurrenceId.value).toBe(movedDay + "T09:00:00");
      expect(
        (await json(await request.get(calendar() + "/events"), Events)).map(
          (item) => item.value.event.title,
        ),
      ).not.toContain("Weekly classes");
      await edit("Individual class");
      await scope.click();
      await expect(page.getByRole("option", { name: "This event", exact: true })).toBeVisible();
      await expect(page.getByRole("option", { name: "All events", exact: true })).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(scope).toHaveAttribute("aria-expanded", "false");
      await expect(button("Delete entire series")).toHaveCount(0);
      await button("Cancel this occurrence").click();
      await button("Cancel occurrence").click();
      await expect(eventButton(operator, "Individual class")).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await addGoogle.click();
      await destination.click();
      await settledSheet(page.getByRole("dialog", { name: "Add event" }));
      await title.fill("Unsaved");
      await operator.goto(origin + "/settings");
      await change(secondGoogleId, false);
      await expect(button("Save to Google")).toBeDisabled();
      await expect(title).toHaveValue("Unsaved");
      await button("Cancel").click();
      await expect(addGoogle).toBeFocused();
      await expect(addGoogle).toHaveAttribute("aria-haspopup", "dialog");
      await addGoogle.press("Enter");
      await settledSheet(page.getByRole("dialog", { name: "Add event" }));
      await expect(title).toBeFocused();
      await title.fill("Check this event");
      await calendarHarness.apply("lose-write");
      await button("Save to Google").click();
      await expect(button("Retry Google save")).toBeEnabled();
      await change(remoteGoogleId, false);
      await expect(button("Retry Google save")).toBeDisabled();
      await expect(page.getByRole("alert")).toContainText(
        "You can’t retry this draft. Check Google Calendar",
      );
      await expect(title).toHaveValue("Check this event");
      await page.keyboard.press("Escape");
      const { question, close } = asked(page, "close");
      await expect(question).toContainText("Your changes may already be saved.");
      await close.tap();
      await expect(page.getByRole("heading", { name: "Calendar", exact: true })).toBeFocused();
      await expect(addGoogle).toHaveCount(0);
      expect((await calendarHarness.inventory()).committed).toBe(5);
    } finally {
      await operator.close();
    }
  });

  for (const repeating of [false, true]) {
    test(`reschedules a Google ${repeating ? "single occurrence" : "one-off with Undo"} from Day without changing other times`, async ({
      calendarHarness,
      request,
      page,
    }) => {
      const { calendar, original } = await studio(calendarHarness, request, repeating);

      const stored = () =>
        request
          .get(calendar() + "/events/" + encodeURIComponent(original.value.event.uid))
          .then((r) => json(r, StoredEvent));

      const day = repeating ? nextDay : movedDay;
      await page.goto(calendarHarness.origin + "/calendar?calendarView=day&date=" + day);

      const change = async () => {
        await page.getByRole("button", { name: /, Open studio$/u }).press("Enter");
        await page.getByRole("button", { name: "Move or resize", exact: true }).press("Enter");
        await pickOption(page.getByRole("combobox", { name: "Change" }), "Resize from end");
        const review = page.getByRole("dialog", { name: "Resize event" });
        await expect(review).toContainText("Google Calendar · Test schedule · " + remoteGoogleId);

        if (repeating) await expect(review).toContainText("This event only");
        await pickTime(timeBox(review, "New end time"), "3:10 PM");

        return review;
      };

      const review = await change();
      await review.getByRole("button", { name: "Cancel" }).press("Enter");
      await expect(review).toHaveCount(0);
      expect((await calendarHarness.inventory()).committed).toBe(1);
      const save = (await change()).getByRole("button", { name: "Save change" });
      await expect(save).toBeEnabled();
      await save.press("Enter");
      const done = page.getByRole("dialog", { name: "Schedule saved" });
      await expect(done).toBeVisible();
      const saved = await stored();
      const undo = done.getByRole("button", { name: "Undo" });

      if (repeating) {
        await expect(undo).toHaveCount(0);
        expect(saved.value.event).toEqual(original.value.event);
        expect(saved.value.overrides).toMatchObject([
          {
            recurrenceId: { value: day + "T13:30:00" },
            patch: { end: { value: day + "T15:10:00" } },
          },
        ]);
        expect((await calendarHarness.inventory()).committed).toBe(2);
      } else {
        expect(saved.value.event.end?.value).toBe(day + "T15:10:00");
        await expect(undo).toBeEnabled();
        await undo.press("Enter");
        await expect(
          page.getByRole("dialog", { name: "Original schedule restored" }),
        ).toBeVisible();
        expect((await stored()).value).toEqual(original.value);
        expect((await calendarHarness.inventory()).committed).toBe(3);
      }
    });
  }

  test("targets original Google instances, keeps exceptions and rejects stale series operations", async ({
    calendarHarness,
    request,
  }) => {
    const { calendar, pin } = await googleLink(calendarHarness, request);
    await calendarHarness.pinGoogle(pin);
    const { linkId } = pin;
    const base = () => calendar() + "/google-events";

    const event = {
      title: "Studio",
      start: DateValue.make({ value: movedDay }),
      end: DateValue.make({ value: nextDay }),
    };

    const create = () =>
      request.post(base(), {
        data: {
          linkId,
          requestId: "f939869e-a0b7-4f7c-876a-6d0a02a66fb2",
          event: { ...event, rrule: { freq: "DAILY" } },
        },
      });

    await calendarHarness.apply("lose-write");
    await json(await create(), GoogleWriteUnconfirmed, 502);
    const original = await json(await create(), StoredEvent);
    expect(original.value.event.rrule).toEqual({ freq: "DAILY" });
    const id = encodeURIComponent(original.value.event.uid);
    const url = () => base() + "/" + id;
    const get = () => request.get(calendar() + "/events/" + id).then((r) => json(r, StoredEvent));
    const version = original.version;

    const update = (data: Partial<typeof GoogleUpdate.Type>) =>
      request.put(url(), { data: { linkId, version, event, ...data } });

    expect((await update({})).status()).toBe(403);

    const changed = await json(
      await update({ scope: "series", event: { ...event, title: "Studio series" } }),
      StoredEvent,
    );

    const slot = { scope: "this" as const, recurrenceId: nextDay, version: changed.version };
    expect((await update({ ...slot, recurrenceId: "2025-01-01" })).status()).toBe(409);

    const moved = await json(
      await update({ ...slot, event: { ...event, title: "Moved lesson" } }),
      StoredEvent,
    );

    expect(moved.value.overrides).toHaveLength(1);
    expect(moved.value.overrides[0]?.patch?.title).toBe("Moved lesson");
    expect((await update(slot)).status()).toBe(409);
    expect((await update({ scope: "series", version: moved.version })).status()).toBe(403);
    expect(
      (
        await request.delete(url(), { params: { linkId, scope: "series", version: moved.version } })
      ).status(),
    ).toBe(403);
    await calendarHarness.apply("race");
    expect((await update({ ...slot, version: moved.version })).status()).toBe(409);
    const remote = await get();
    expect(remote.value.overrides[0]?.patch?.title).toBe("Remote PATCH");

    const remove = (version: string) =>
      request.delete(url(), { params: { linkId, scope: "this", recurrenceId: movedDay, version } });

    await calendarHarness.apply("race");
    expect((await remove(remote.version)).status()).toBe(409);
    const conflict = await get();
    expect(conflict.value.overrides.some((item) => item.patch?.title === "Remote DELETE")).toBe(
      true,
    );
    expect((await remove(conflict.version)).status()).toBe(204);
    await calendarHarness.restart();
    await json(await request.post(calendar() + "/refresh"), StoredCalendar);
    const saved = await get();
    expect(saved.value.overrides).toHaveLength(2);
    expect(saved.value.overrides.some((item) => item.cancelled)).toBe(true);
    expect(saved.value.overrides.some((item) => item.patch?.title === "Remote PATCH")).toBe(true);
    expect((await calendarHarness.inventory()).committed).toBe(4);
  });

  test("writes a single appointment through Google and reads it back in Agenda", async ({
    calendarHarness,
    request,
    page,
  }) => {
    const { calendar, pin } = await googleLink(calendarHarness, request);
    const title = "Pottery class";

    const data = {
      linkId: pin.linkId,
      requestId: "7698ab0d-d568-47f8-9c83-92212ec6caa1",
      event: {
        title,
        start: ZonedValue.make({ value: movedDay + "T13:30:00", timeZone }),
        end: ZonedValue.make({ value: movedDay + "T14:30:00", timeZone }),
      },
    };

    const create = () => request.post(`${calendar()}/google-events`, { data });
    await json(await create(), ReadOnlyCalendar, 403);
    await json(await request.post(`${calendar()}/refresh`), StoredCalendar);

    for (const mismatch of [
      { remoteId: "other@example.test" },
      { linkId: "stale" },
      { calendarId: "another" },
      { accountId: "another" },
      { accountUpdatedAt: "stale" },
    ]) {
      await calendarHarness.pinGoogle({ ...pin, ...mismatch });
      await json(await create(), ReadOnlyCalendar, 403);
    }

    await calendarHarness.pinGoogle(pin);
    expect(
      (
        await request.post(calendar() + "/google-events", { data: { ...data, linkId: "replaced" } })
      ).status(),
    ).toBe(409);

    const gap = {
      ...data.event,
      start: ZonedValue.make({ value: movedDay + "T02:30:00", timeZone }),
    };

    expect(
      (
        await request.post(calendar() + "/google-events", { data: { ...data, event: gap } })
      ).status(),
    ).toBe(400);
    await calendarHarness.apply("reader");
    await json(await create(), ReadOnlyCalendar, 403);
    expect((await calendarHarness.inventory()).attempts).toBe(0);
    await calendarHarness.apply("writer");
    await calendarHarness.apply("lose-write");
    await json(await create(), GoogleWriteUnconfirmed, 502);
    expect((await calendarHarness.inventory()).committed).toBe(1);
    await calendarHarness.restart();
    const stored = await json(await create(), StoredEvent);
    expect(
      (
        await request.post(calendar() + "/google-events", {
          data: { ...data, event: { ...data.event, title: "Duplicate" } },
        })
      ).status(),
    ).toBe(409);
    const inventory = await calendarHarness.inventory();
    expect(inventory.committed).toBe(1);
    expect(inventory.titles.filter((value) => value === title)).toHaveLength(1);
    expect(stored.value.event.title).toBe(title);
    await json(await request.post(`${calendar()}/refresh`), StoredCalendar);
    await page.goto(`${calendarHarness.origin}/calendar?date=${movedDay}&calendarView=agenda`);
    await expect(eventButton(page, title)).toHaveCount(1);
    await expect(eventButton(page, title)).toBeVisible();
    const uid = encodeURIComponent(stored.value.event.uid);
    const url = calendar() + "/google-events/" + uid;
    const get = async () => json(await request.get(calendar() + "/events/" + uid), StoredEvent);

    const update = (version: string) =>
      request.put(url, {
        data: { linkId: pin.linkId, version, event: { ...data.event, title: "Updated here" } },
      });

    const remove = (version: string) =>
      request.delete(url, { params: { linkId: pin.linkId, version } });

    await calendarHarness.apply("race");
    expect((await update(stored.version)).status()).toBe(409);
    await expect(eventButton(page, "Remote PATCH")).toBeVisible();
    expect((await remove(stored.version)).status()).toBe(409);
    const edited = await json(await update((await get()).version), StoredEvent);
    await expect(eventButton(page, "Updated here")).toBeVisible();
    await calendarHarness.apply("race");
    expect((await remove(edited.version)).status()).toBe(409);
    await expect(eventButton(page, "Remote DELETE")).toBeVisible();
    await calendarHarness.apply("remote-edit");
    await json(await request.post(calendar() + "/refresh"), StoredCalendar);
    await expect(eventButton(page, "Changed in Google")).toBeVisible();
    expect((await remove((await get()).version)).status()).toBe(204);
    await expect(eventButton(page, "Changed in Google")).toHaveCount(0);
    expect((await calendarHarness.inventory()).committed).toBe(3);
    await calendarHarness.apply("read-scope");
    const before = await calendarHarness.inventory();
    await json(await create(), ReadOnlyCalendar, 403);
    expect(await calendarHarness.inventory()).toEqual(before);
  });

  test("keeps unowned appointments untouched and reconciles lost Google edit and delete replies", async ({
    calendarHarness,
    request,
  }) => {
    const { calendar, pin } = await googleLink(calendarHarness, request);
    await calendarHarness.pinGoogle(pin);
    await json(await request.post(calendar() + "/refresh"), StoredCalendar);
    const { linkId } = pin;
    const base = calendar() + "/google-events";
    const read = (uid: string) => request.get(calendar() + "/events/" + encodeURIComponent(uid));
    const pickup = await json(await read("pickup"), StoredEvent);
    await json(
      await request.delete(base + "/pickup", { params: { linkId, version: pickup.version } }),
      ReadOnlyCalendar,
      403,
    );
    expect((await calendarHarness.inventory()).attempts).toBe(0);

    const event = {
      title: "Museum day",
      start: DateValue.make({ value: movedDay }),
      end: DateValue.make({ value: nextDay }),
    };

    const original = await json(
      await request.post(base, {
        data: { linkId, requestId: "61865387-9ff7-4418-afa5-50575ab079a7", event },
      }),
      StoredEvent,
    );

    const { uid } = original.value.event;
    const url = base + "/" + encodeURIComponent(uid);

    const update = () =>
      request.put(url, {
        data: { linkId, version: original.version, event: { ...event, title: "Library day" } },
      });

    await calendarHarness.apply("lose-write");
    await json(await update(), GoogleWriteUnconfirmed, 502);
    expect((await update()).status()).toBe(409);
    const changed = await json(await read(uid), StoredEvent);
    expect(changed.value.event.title).toBe("Library day");
    expect(changed.value.event.end).toEqual(event.end);

    const remove = () => request.delete(url, { params: { linkId, version: changed.version } });
    await calendarHarness.apply("lose-write");
    await json(await remove(), GoogleWriteUnconfirmed, 502);
    expect((await remove()).status()).toBe(409);
    expect((await read(uid)).status()).toBe(404);
    expect((await calendarHarness.inventory()).committed).toBe(3);
  });

  test("refuses Google publication to a primary calendar and keeps the draft", async ({
    calendarHarness,
    page,
    request,
  }) => {
    const { pin } = await googleLink(calendarHarness, request);
    await calendarHarness.pinGoogle(pin);
    await calendarHarness.apply("primary");
    await page.goto(calendarHarness.origin + "/calendar?calendarView=agenda&date=" + movedDay);
    await eventButton(page, "Add to Google").click();
    await settledSheet(page.getByRole("dialog", { name: "Add event" }));
    await page.getByLabel("Title", { exact: true }).fill("Private class");
    await eventButton(page, "Save to Google").click();
    await expect(page.getByRole("alert")).toHaveText(
      "This calendar is no longer available for editing.",
    );
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Private class");
    await expect(eventButton(page, "Retry Google save")).toHaveCount(0);
    expect((await calendarHarness.inventory()).attempts).toBe(0);
  });

  test("keeps uncertain Google edits and deletions locked across an access failure", async ({
    calendarHarness,
    request,
    page,
  }) => {
    const { pin } = await googleLink(calendarHarness, request);
    await calendarHarness.pinGoogle(pin);
    await page.goto(calendarHarness.origin + "/calendar?calendarView=agenda&date=" + movedDay);

    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const input = page.getByLabel("Title", { exact: true });
    const alert = page.getByRole("alert");
    const retry = button("Retry Google save");
    await button("Add to Google").click();
    await settledSheet(page.getByRole("dialog", { name: "Add event" }));
    await input.fill("Original");
    await calendarHarness.apply("fail-token");
    await button("Save to Google").click();
    await expect(alert).toContainText("Couldn’t publish to Google");
    await expect(input).toBeEditable();
    await expect(retry).toHaveCount(0);
    expect((await calendarHarness.inventory()).attempts).toBe(0);
    await input.fill("Class");
    await button("Save to Google").click();

    const open = async (name: string) => {
      await eventButton(page, name).click();
      await button("Edit event").click();
      await settledSheet(page.getByRole("dialog", { name: "Edit event" }));
      await expect(input).toHaveValue(name);
    };

    await open("Class");
    await input.fill("Moved class");
    await calendarHarness.apply("lose-write");
    await button("Save to Google").click();
    await expect(retry).toBeFocused();
    await calendarHarness.apply("fail-token");
    await retry.click();
    await expect(alert).toHaveText(/Google save unconfirmed.*ask its owner/);
    await expect(input).not.toBeEditable();
    await expect(button("Delete from Google")).toBeDisabled();
    await retry.click();
    await expect(alert).toHaveText(/Google save unconfirmed.*changed/);
    await expect(retry).toBeDisabled();
    await button("Cancel").click();

    await open("Moved class");
    const dialog = page.getByRole("alertdialog", { name: "Delete from Google?" });
    const confirm = dialog.getByRole("button", { name: "Delete from Google" });
    await button("Delete from Google").click();
    await calendarHarness.apply("lose-write");
    await confirm.click();
    await expect(dialog.getByRole("alert")).toContainText("Google deletion unconfirmed");
    await button("Back to edit").click();
    await expect(dialog).toBeHidden();
    await expect(input).not.toBeEditable();
    await expect(button("Save to Google")).toBeDisabled();
    await expect(alert).toContainText("Google deletion unconfirmed");
    await button("Delete from Google").click();
    await calendarHarness.apply("fail-token");
    await confirm.click();
    await expect(dialog.getByRole("alert")).toHaveText(
      /Google deletion unconfirmed.*ask its owner/,
    );
    await confirm.click();
    await expect(dialog).toBeHidden();
    await expect(button("Cancel")).toBeFocused();
    await expect(button("Delete from Google")).toBeDisabled();
    await expect(alert).toContainText("Google deletion unconfirmed");
    await button("Cancel").click();
    await expect(eventButton(page, "Moved class")).toHaveCount(0);
    expect((await calendarHarness.inventory()).committed).toBe(3);
  });

  for (const fault of ["lose-write", "fail-list"] as const) {
    test(`reconciles a Google create in the editor and on a peer after ${fault}`, async ({
      calendarHarness,
      request,
      page,
      browser,
    }) => {
      const { pin } = await googleLink(calendarHarness, request);
      await calendarHarness.pinGoogle(pin);
      const { origin } = calendarHarness;
      const peer = await browser.newPage({ timezoneId: timeZone, serviceWorkers: "block" });

      try {
        for (const display of [page, peer]) {
          await display.route("**/*", (route) =>
            new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
          );

          const ready = display.waitForResponse(
            (r) => r.url() === origin + "/api/changes" && r.ok(),
          );

          await display.goto(origin + "/calendar?calendarView=agenda&date=" + movedDay);
          await ready;
          await expect(eventButton(display, titles.series)).toBeVisible();
        }

        const title = "Community pottery";
        const button = (name: string) => page.getByRole("button", { name, exact: true });
        const input = page.getByLabel("Title", { exact: true });
        const posted: { url: string; body: string | null }[] = [];
        page.on("request", (r) => {
          if (r.method() === "POST" && r.url().endsWith("/google-events"))
            posted.push({ url: r.url(), body: r.postData() });
        });
        await button("Add to Google").click();
        await settledSheet(page.getByRole("dialog", { name: "Add event" }));
        await input.fill(title);
        await calendarHarness.apply(fault);
        await button("Save to Google").click();
        await expect(page.getByText(/Google save unconfirmed/)).toBeVisible();
        await expect(input).not.toBeEditable();
        expect((await calendarHarness.inventory()).committed).toBe(1);
        const retry = button("Retry Google save");
        await expect(retry).toBeFocused();
        await expect(retry).toBeInViewport({ ratio: 1 });
        await calendarHarness.apply("fail-token");
        const rejected = page.waitForResponse((r) => r.url().endsWith("/google-events"));
        await page.keyboard.press("Enter");
        expect(await (await rejected).json()).toHaveProperty("_tag", "SubscriptionFeedError");
        await expect(retry).toBeFocused();
        await expect(page.getByRole("alert")).toHaveText(/Google save unconfirmed.*ask its owner/);
        await expect(input).not.toBeEditable();
        await expect(input).toHaveValue(title);
        await expect(retry).toBeInViewport({ ratio: 1 });
        expect((await calendarHarness.inventory()).committed).toBe(1);
        await page.keyboard.press("Enter");

        for (const display of [page, peer]) {
          await expect(eventButton(display, title)).toHaveCount(1);
          await expect(eventButton(display, title)).toBeVisible();
        }

        expect(posted).toEqual([posted[0], posted[0], posted[0]]);

        const inventory = await calendarHarness.inventory();
        expect(inventory.committed).toBe(1);
        expect(inventory.titles.filter((value) => value === title)).toHaveLength(1);

        if (fault === "fail-list") return;

        const open = async (name: string) => {
          await eventButton(page, name).click();
          await button("Edit event").click();
          await settledSheet(page.getByRole("dialog", { name: "Edit event" }));
          await expect(input).toHaveValue(name);
        };

        await open(title);
        await input.fill("Studio");
        await calendarHarness.apply("race");
        await button("Save to Google").click();
        await expect(page.getByText(/changed on another device/)).toBeVisible();
        await expect(input).toHaveValue("Studio");
        await expect(eventButton(peer, "Remote PATCH")).toBeVisible();
        await button("Cancel").click();
        await open("Remote PATCH");
        await input.fill("Studio");
        await button("Save to Google").click();
        await expect(eventButton(peer, "Studio")).toBeVisible();
        await open("Studio");

        const remove = async () => {
          await button("Delete from Google").click();
          await page
            .getByRole("alertdialog", { name: "Delete from Google?" })
            .getByRole("button", { name: "Delete from Google" })
            .click();
        };

        await calendarHarness.apply("race");
        await remove();
        await expect(page.getByRole("alertdialog")).toHaveCount(0);
        await expect(page.getByRole("alert").getByText(/changed on another device/)).toBeVisible();
        await expect(eventButton(peer, "Remote DELETE")).toBeVisible();
        await button("Cancel").click();
        await open("Remote DELETE");
        await remove();
        await expect(eventButton(peer, "Remote DELETE")).toHaveCount(0);
        expect((await calendarHarness.inventory()).committed).toBe(3);
      } finally {
        await peer.close();
      }
    });
  }
});
