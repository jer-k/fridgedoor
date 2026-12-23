import { expect, type APIRequestContext, type APIResponse, type Page } from "@playwright/test";
import { Schema } from "effect";
import { Occurrence } from "../../packages/calendar/src/model-entry.ts";
import {
  ReadOnlyCalendar,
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
  providers,
  remoteCalDavHref,
  type Provider,
  remoteGoogleId,
  timeZone,
  titles,
} from "../../apps/server/test/calendar-harness/scenario.ts";
import { test } from "../support/calendar-harness.ts";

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
