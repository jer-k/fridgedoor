import { NodeSyncScheduler } from "../../src/node/sync-driver.ts";
import { assert, describe, layer } from "@effect/vitest";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { calendar } from "@fridgedoor/calendar/testing";
import {
  ics,
  makeFakeCalDav,
  multi,
  password,
  username,
} from "@fridgedoor/calendar/testing/caldav";
import { Clock, ConfigProvider, Effect, Fiber, Latch, Layer, Redacted } from "effect";
import { SecureRandom } from "effect/crypto";
import { TestClock } from "effect/testing";
import { CalDavCalendars } from "../../src/feeds/caldav-calendars.ts";
import { layerUrl } from "../../src/node/database.ts";
import { HouseholdCalendarStore } from "../../src/calendars/store.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";

const pgUrl = process.env["TEST_DATABASE_URL"];

const databases = [
  { dialect: "sqlite", url: ":memory:" },
  ...(pgUrl === undefined ? [] : [{ dialect: "pg", url: pgUrl }]),
];

describe.each(databases)("CalDAV polling ($dialect)", ({ url }) => {
  layer(layerUrl(url, "caldav_poll_calendar_"))((it) => {
    it.effect("discards a refresh that finishes after the account is disconnected", () => {
      const fake = makeFakeCalDav();

      const worker = CalDavCalendars.layer.pipe(
        Layer.provideMerge([NodeSyncScheduler, HouseholdCalendarStore.layer]),
        Layer.provide([fake.layer, IcsFeedPolicyLive]),
      );

      return Effect.gen(function* () {
        const service = yield* CalDavCalendars;
        const householdCalendars = yield* HouseholdCalendarStore;
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        const arrived = yield* Latch.make();
        const held = Promise.withResolvers<Response>();
        fake.put("a.ics", ics("a", "Before"));

        const account = yield* service.connect({
          kind: "generic",
          baseUrl: fake.base,
          username,
          password: Redacted.make(password),
        });

        yield* service.save({
          source: "caldav",
          value: calendar({ id }),
          ownerId: null,
          caldav: { accountId: account.id, href: fake.collection },
          enabled: false,
        });

        const events = yield* store.listEvents(id);
        const state = yield* store.getSyncState(id);
        fake.put("a.ics", ics("a", "After"));
        fake.respondOnce(({ body }) => {
          if (!body.includes("c:calendar-multiget")) return false;

          arrived.openUnsafe();

          return true;
        }, held.promise);

        const refresh = yield* service.refresh(id).pipe(Effect.forkScoped);
        yield* arrived.await;
        yield* service.disconnect(account.id);
        const disconnected = yield* householdCalendars.get(id);
        held.resolve(
          multi(
            `<w:response><w:href>a.ics</w:href><w:propstat><w:prop><k:calendar-data><![CDATA[${ics("a", "After")}]]></k:calendar-data></w:prop><w:status>HTTP/1.1 200 OK</w:status></w:propstat></w:response>`,
          ),
        );

        assert.deepEqual(yield* Fiber.join(refresh), disconnected);
        assert.deepEqual(yield* store.getSyncState(id), state);
        assert.deepEqual(yield* store.listEvents(id), events);

        yield* store.deleteCalendar(id, disconnected.version);
        yield* householdCalendars.removeOwner(id);
      }).pipe(Effect.provide(worker));
    });

    it.effect(
      "honours Retry-After, backs off on 503, and resumes the regular interval after success",
      () => {
        const fake = makeFakeCalDav();

        const worker = CalDavCalendars.layer.pipe(
          Layer.provideMerge([NodeSyncScheduler, HouseholdCalendarStore.layer]),
          Layer.provide([fake.layer, IcsFeedPolicyLive]),
          Layer.provide(
            ConfigProvider.layer(
              ConfigProvider.fromUnknown({ CALENDAR_CALDAV_POLL_INTERVAL_SECONDS: 10 }),
            ),
          ),
        );

        return Effect.gen(function* () {
          const service = yield* CalDavCalendars;
          const householdCalendars = yield* HouseholdCalendarStore;
          const scheduler = yield* SyncScheduler;
          const store = yield* CalendarStore;
          const id = SecureRandom.uuidV4Unsafe();

          const account = yield* service.connect({
            kind: "generic",
            baseUrl: fake.base,
            username,
            password: Redacted.make(password),
          });

          const created = yield* service.save({
            source: "caldav",
            value: calendar({ id }),
            ownerId: null,
            caldav: { accountId: account.id, href: fake.collection },
          });

          const delay = (next: string | null | undefined) =>
            Effect.map(Clock.currentTimeMillis, (now) => Date.parse(next ?? "") - now);

          const advance = Effect.fn(function* (next: string | null | undefined) {
            const count = fake.requests.length;

            yield* TestClock.adjust((yield* delay(next)) - 1);
            assert.lengthOf(fake.requests, count);

            for (let tick = 0; tick < 10 && count === fake.requests.length; tick++) {
              yield* TestClock.adjust("1 second");
              yield* TestClock.withLive(Effect.sleep("2 millis"));
            }

            assert.isAbove(fake.requests.length, count);
            yield* scheduler.withPermit(id)(Effect.void);

            return (yield* householdCalendars.get(id)).sync;
          });

          fake.respondOnce(
            ({ method }) => method === "REPORT",
            new Response(null, { status: 429, headers: { "retry-after": "180" } }),
          );
          const limited = yield* advance(created.sync?.nextAttemptAt);
          assert.equal((yield* store.getSyncState(id))?.value.failureCount, 1);
          assert.equal(limited?.lastError, "CalDAV server returned HTTP 429");
          assert.closeTo(yield* delay(limited?.nextAttemptAt), 180_000, 2000);

          fake.respondOnce(
            ({ method }) => method === "REPORT",
            new Response(null, { status: 503 }),
          );
          const unavailable = yield* advance(limited?.nextAttemptAt);
          assert.equal((yield* store.getSyncState(id))?.value.failureCount, 2);
          assert.equal(unavailable?.lastError, "CalDAV server returned HTTP 503");
          assert.closeTo(yield* delay(unavailable?.nextAttemptAt), 40_000, 6000);

          fake.put("dentist.ics", ics("dentist", "Dentist"));
          const recovered = yield* advance(unavailable?.nextAttemptAt);
          assert.equal((yield* store.getSyncState(id))?.value.failureCount, 0);
          assert.isNull(recovered?.lastError);
          assert.closeTo(yield* delay(recovered?.nextAttemptAt), 10_000, 3000);
          assert.equal((yield* store.getEvent(id, "dentist")).value.event.title, "Dentist");

          fake.respondOnce(
            ({ method }) => method === "REPORT",
            new Response(null, { status: 503, headers: { "retry-after": "172800" } }),
          );

          assert.equal((yield* service.refresh(id).pipe(Effect.flip))._tag, "CalDavError");

          const current = yield* householdCalendars.get(id);

          assert.equal(yield* delay(current.sync?.nextAttemptAt), 172_800_000);
          yield* scheduler.withPermit(id)(
            Effect.andThen(
              store.deleteCalendar(id, current.version),
              householdCalendars.removeOwner(id),
            ),
          );
          yield* service.disconnect(account.id);
        }).pipe(Effect.provide(worker));
      },
    );
  });
});
