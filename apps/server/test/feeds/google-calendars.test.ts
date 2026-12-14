import { NodeSyncScheduler } from "../../src/node/sync-driver.ts";
import { assert, describe, layer } from "@effect/vitest";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { calendar } from "@fridgedoor/calendar/testing";
import {
  Clock,
  ConfigProvider,
  Context,
  Effect,
  Fiber,
  Latch,
  Layer,
  Queue,
  Redacted,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, Statement } from "effect/sql";
import { TestClock } from "effect/testing";
import {
  fakeClientId,
  fakeClientSecret,
  makeFakeGoogle,
  timed,
  type FakeGoogle,
} from "@fridgedoor/calendar/testing/google";
import { layerUrl } from "../../src/node/database.ts";
import { GoogleCalendars } from "../../src/feeds/google-calendars.ts";
import { HouseholdCalendarStore } from "../../src/calendars/store.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { googleAccountsTable } from "../../src/migrations/index.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";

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

const configured = {
  GOOGLE_CLIENT_ID: fakeClientId,
  GOOGLE_CLIENT_SECRET: Redacted.value(fakeClientSecret),
  CALENDAR_GOOGLE_POLL_INTERVAL_SECONDS: 10,
};

const worker = (fake: FakeGoogle, config: Record<string, string | number>) =>
  GoogleCalendars.layer.pipe(
    Layer.provideMerge(NodeSyncScheduler),
    Layer.provideMerge(HouseholdCalendarStore.layer),
    Layer.provide([fake.layer, IcsFeedPolicyLive]),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(config))),
  );

describe.each(databases)("Google calendar service ($dialect)", ({ url, dialect }) => {
  layer(layerUrl(url, "google_poll_calendar_"))((it) => {
    it.effect("discards a refresh that finishes after the account is disconnected", () => {
      const fake = makeFakeGoogle();

      return Effect.gen(function* () {
        const google = yield* GoogleCalendars;
        const householdCalendars = yield* HouseholdCalendarStore;
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        const arrived = yield* Latch.make();
        const release = yield* Latch.make();
        fake.addCalendar(family, { primary: true, timeZone: la });

        const account = yield* google.connect(fake.issueRefreshToken());
        yield* google.save({
          source: "google",
          value: calendar({ id, timeZone: la }),
          ownerId: null,
          google: { accountId: account.id, calendarId: family },
          enabled: false,
        });

        const events = yield* store.listEvents(id);
        const state = yield* store.getSyncState(id);
        fake.putEvent(family, {
          id: "dentist",
          iCalUID: "dentist@google.com",
          summary: "Dentist",
          start: timed("2026-03-04T09:00:00-08:00", la),
          end: timed("2026-03-04T10:00:00-08:00", la),
        });
        fake.holdRequests(arrived.open.pipe(Effect.andThen(release.await)));

        const refresh = yield* google.refresh(id).pipe(Effect.forkScoped);
        yield* arrived.await;
        yield* google.disconnect(account.id);
        const disconnected = yield* householdCalendars.get(id);
        yield* release.open;

        assert.deepEqual(yield* Fiber.join(refresh), disconnected);
        assert.deepEqual(yield* store.getSyncState(id), state);
        assert.deepEqual(yield* store.listEvents(id), events);

        yield* store.deleteCalendar(id, disconnected.version);
        yield* householdCalendars.removeOwner(id);
      }).pipe(Effect.provide(worker(fake, configured)));
    });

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

        yield* Effect.scoped(
          Effect.gen(function* () {
            const services = yield* Layer.build(worker(fake, configured));
            const google = Context.get(services, GoogleCalendars);
            const scheduler = Context.get(services, SyncScheduler);
            const householdCalendars = Context.get(services, HouseholdCalendarStore);

            yield* Effect.addFinalizer(() =>
              sql
                .withTransaction(
                  Effect.gen(function* () {
                    const current = yield* store.getCalendar(id);
                    yield* store.deleteCalendar(id, current.version);
                    yield* householdCalendars.removeOwner(id);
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

              return yield* householdCalendars.get(id);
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

    it.effect("backs off after restarting without Google OAuth configuration", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        const fake = makeFakeGoogle();
        fake.addCalendar("ada@example.test", { timeZone: la, primary: true });

        const { created, account } = yield* Effect.gen(function* () {
          const google = yield* GoogleCalendars;
          const account = yield* google.connect(fake.issueRefreshToken());

          const created = yield* google.save({
            value: calendar({ id, timeZone: la }),
            source: "google",
            ownerId: null,
            google: { accountId: account.id, calendarId: "ada@example.test" },
          });

          return { created, account };
        }).pipe(Effect.provide(worker(fake, configured)));

        const before = yield* store.getSyncState(id);
        const requests = fake.requests.length;

        yield* Effect.gen(function* () {
          const google = yield* GoogleCalendars;
          const householdCalendars = yield* HouseholdCalendarStore;
          const scheduler = yield* SyncScheduler;
          const now = yield* Clock.currentTimeMillis;
          const wait = Date.parse(created.sync?.nextAttemptAt ?? "") - now;

          yield* TestClock.adjust(wait);

          for (let tick = 0; tick < 5; tick++) {
            yield* TestClock.adjust("1 second");
            yield* TestClock.withLive(Effect.sleep("2 millis"));
            yield* scheduler.withPermit(id)(Effect.void);

            if ((yield* store.getSyncState(id))?.value.failureCount === 1) break;
          }

          const current = yield* householdCalendars.get(id);
          assert.equal(current.version, created.version);
          assert.equal(current.sync?.lastSyncAt, created.sync?.lastSyncAt);
          assert.include(current.sync?.lastError ?? "", "GOOGLE_CLIENT_ID");
          const after = yield* store.getSyncState(id);
          assert.equal(after?.value.failureCount, 1);
          assert.equal(after?.value.cursor, before?.value.cursor);

          const remaining =
            Date.parse(current.sync?.nextAttemptAt ?? "") - (yield* Clock.currentTimeMillis);

          assertJittered(remaining, 20_000);
          yield* TestClock.adjust("5 seconds");
          yield* scheduler.withPermit(id)(Effect.void);
          assert.deepEqual(yield* store.getSyncState(id), after);
          assert.equal(fake.requests.length, requests);

          yield* google.disconnect(account.id);
          yield* store.deleteCalendar(id, current.version);
          yield* householdCalendars.removeOwner(id);
        }).pipe(Effect.provide(worker(fake, {})));
      }),
    );

    it.effect("keeps one account ID when two new connects race for the same email", () => {
      const primary = `${SecureRandom.uuidV4Unsafe()}@example.test`;
      const fake = makeFakeGoogle();
      fake.addCalendar(primary, { primary: true });

      return Effect.gen(function* () {
        const google = yield* GoogleCalendars;
        const gate = yield* Latch.make();
        let inserts = 0;

        const [first, second] = yield* Effect.all(
          [google.connect(fake.issueRefreshToken()), google.connect(fake.issueRefreshToken())],
          { concurrency: "unbounded" },
        ).pipe(
          Effect.provideService(Statement.CurrentTransformer, (statement) => {
            if (
              dialect !== "Postgres" ||
              !statement.compile()[0].includes(`INSERT INTO "${googleAccountsTable}"`)
            ) {
              return Effect.succeed(statement);
            }

            inserts++;

            return (inserts === 2 ? gate.open : gate.await).pipe(Effect.as(statement));
          }),
        );

        assert.equal(first.email, primary);
        assert.equal(second.id, first.id);
        assert.equal(second.createdAt, first.createdAt);
        const accounts = yield* google.listAccounts();
        assert.deepEqual(
          accounts.filter(({ email }) => email === primary).map(({ id }) => id),
          [first.id],
        );

        if (dialect === "Postgres") assert.equal(inserts, 2);

        yield* google.disconnect(first.id);
      }).pipe(Effect.provide(worker(fake, configured)));
    });
  });
});
