import { assert, describe, layer } from "@effect/vitest";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { calendar } from "@fridgedoor/calendar/testing";
import { Clock, ConfigProvider, Context, Effect, Layer, Queue, Redacted } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import {
  fakeClientId,
  fakeClientSecret,
  makeFakeGoogle,
  timed,
} from "@fridgedoor/calendar/testing/google";
import { layerUrl } from "../src/database.ts";
import { GoogleCalendars } from "../src/google-calendars.ts";
import { Household } from "../src/household.ts";
import { IcsFeedPolicy } from "../src/ics-feed-network.ts";
import { SyncScheduler } from "../src/sync-scheduler.ts";

const la = "America/Los_Angeles";

const family = "family@group.calendar.google.test";

const assertJittered = (delayMs: number, baseMs: number, jitter = 0.1) => {
  assert.isAtLeast(delayMs, baseMs * (1 - jitter) - 2000);
  assert.isAtMost(delayMs, baseMs * (1 + jitter));
};

const pgUrl = process.env["TEST_DATABASE_URL"];

const databases = [
  { dialect: "SQLite", url: ":memory:" },
  ...(pgUrl === undefined ? [] : [{ dialect: "Postgres", url: pgUrl }]),
];

describe.each(databases)("Google calendar polling ($dialect)", ({ url }) => {
  layer(layerUrl(url, "google_poll_calendar_"))((it) => {
    it.effect("polls on its interval, backs off on rate limits and outages, and recovers", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const sql = yield* SqlClient.SqlClient;
        const id = SecureRandom.uuidV4Unsafe();
        const arrivals = yield* Queue.unbounded<string>();

        const fake = makeFakeGoogle(({ path }) => {
          if (path.endsWith("/events")) Queue.offerUnsafe(arrivals, path);
        });

        fake.addCalendar("ada@example.test", { timeZone: la, primary: true });
        fake.addCalendar(family, { timeZone: la });
        fake.putEvent(family, {
          id: "dentist",
          iCalUID: "dentist@google.com",
          summary: "Dentist",
          start: timed("2026-03-04T09:00:00-08:00", la),
          end: timed("2026-03-04T10:00:00-08:00", la),
        });

        const worker = GoogleCalendars.layer.pipe(
          Layer.provideMerge(SyncScheduler.layer),
          Layer.provideMerge(Household.layer),
          Layer.provide(fake.layer),
          Layer.provide(IcsFeedPolicy.layer),
          Layer.provide(
            ConfigProvider.layer(
              ConfigProvider.fromUnknown({
                GOOGLE_CLIENT_ID: fakeClientId,
                GOOGLE_CLIENT_SECRET: Redacted.value(fakeClientSecret),
                CALENDAR_GOOGLE_POLL_INTERVAL_SECONDS: 10,
              }),
            ),
          ),
        );

        yield* Effect.scoped(
          Effect.gen(function* () {
            const services = yield* Layer.build(worker);
            const google = Context.get(services, GoogleCalendars);
            const scheduler = Context.get(services, SyncScheduler);
            const household = Context.get(services, Household);

            yield* Effect.addFinalizer(() =>
              sql
                .withTransaction(
                  Effect.gen(function* () {
                    const current = yield* store.getCalendar(id);
                    yield* store.deleteCalendar(id, current.version);
                    yield* household.removeOwner(id);
                  }),
                )
                .pipe(Effect.ignore),
            );

            const account = yield* google.connect(fake.issueRefreshToken());

            const created = yield* google.save({
              value: calendar({ id, timeZone: la }),
              source: "google",
              ownerId: null,
              google: { accountId: account.id, calendarId: family },
            });

            assert.equal(
              yield* Queue.take(arrivals),
              `/calendar/v3/calendars/${encodeURIComponent(family)}/events`,
            );

            const delay = (next: string | null | undefined) =>
              Effect.map(Clock.currentTimeMillis, (now) => Date.parse(next ?? "") - now);

            const advanceToPoll = Effect.fn(function* (next: string | null | undefined) {
              const wait = yield* delay(next);
              assert.isAbove(wait, 0);
              yield* TestClock.adjust(wait - 1);
              assert.equal(yield* Queue.size(arrivals), 0);

              for (let tick = 0; tick < 20 && (yield* Queue.size(arrivals)) === 0; tick++) {
                yield* TestClock.adjust("1 second");
                yield* TestClock.withLive(Effect.sleep("2 millis"));
              }

              assert.equal(yield* Queue.size(arrivals), 1);
              yield* Queue.take(arrivals);
              yield* scheduler.withPermit(id)(Effect.void);

              return yield* household.getCalendar(id);
            });

            assertJittered(yield* delay(created.sync?.nextAttemptAt), 10_000);

            fake.failNext("/events", { status: 429 });
            const limited = yield* advanceToPoll(created.sync?.nextAttemptAt);
            assert.equal(limited.sync?.lastError, "Google Calendar rate limit exceeded");
            assert.equal((yield* store.getSyncState(id))?.value.failureCount, 1);
            assertJittered(yield* delay(limited.sync?.nextAttemptAt), 20_000);

            fake.failNext("/events", {
              status: 403,
              reason: "userRateLimitExceeded",
              retryAfter: "300",
            });

            const retryAfter = yield* advanceToPoll(limited.sync?.nextAttemptAt);
            assert.equal((yield* store.getSyncState(id))?.value.failureCount, 2);
            assertJittered(yield* delay(retryAfter.sync?.nextAttemptAt), 300_000, 0);

            fake.failNext("/events", { status: 503 });
            const unavailable = yield* advanceToPoll(retryAfter.sync?.nextAttemptAt);
            assert.equal(unavailable.sync?.lastError, "Google Calendar returned HTTP 503");
            assert.equal((yield* store.getSyncState(id))?.value.failureCount, 3);
            assertJittered(yield* delay(unavailable.sync?.nextAttemptAt), 80_000);

            fake.putEvent(family, {
              id: "piano",
              iCalUID: "piano@google.com",
              summary: "Piano",
              start: timed("2026-03-05T16:00:00-08:00", la),
              end: timed("2026-03-05T17:00:00-08:00", la),
            });

            const recovered = yield* advanceToPoll(unavailable.sync?.nextAttemptAt);
            assert.isNull(recovered.sync?.lastError);
            assert.equal((yield* store.getSyncState(id))?.value.failureCount, 0);
            assertJittered(yield* delay(recovered.sync?.nextAttemptAt), 10_000);
            assert.lengthOf(yield* store.listEvents(id), 2);

            const rendered = JSON.stringify([recovered, limited, retryAfter, unavailable]);

            for (const secret of fake.secrets()) assert.notInclude(rendered, secret);
          }),
        );

        const requests = fake.requests.length;
        yield* TestClock.adjust("10 minutes");
        assert.equal(fake.requests.length, requests);
      }),
    );
  });
});
