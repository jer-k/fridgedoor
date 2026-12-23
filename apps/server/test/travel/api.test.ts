import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { calendar, date, event, utc, zoned } from "@fridgedoor/calendar/testing";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { InvalidCalendarRequest, ReadOnlyCalendar } from "@fridgedoor/domain/calendar";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, Layer, Result, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { apiLayer } from "../../src/api.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { googleUrl, ics, makeFakeFeed, vevent } from "../fake-ics-feed.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const pg = process.env["TEST_DATABASE_URL"];

const prefix = "travel_test_";

const databases = [
  { name: "SQLite", layer: layerUrl(":memory:", prefix) },
  ...(pg === undefined
    ? []
    : [
        {
          name: "Postgres",
          layer: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), (url) => layerUrl(url, prefix))),
        },
      ]),
];

const utcRange = { from: "2026-01-01T00:00:00Z", to: "2026-01-02T00:00:00Z", timeZone: "UTC" };

const conflict = new Conflict({ id: "appointment" });

for (const database of databases) {
  const fake = makeFakeFeed();

  const server = HttpRouter.serve(apiLayer(scheduler), {
    disableListenLog: true,
    disableLogger: true,
  }).pipe(
    Layer.provide([IcsFeedPolicyLive, fake.layer]),
    Layer.provideMerge(database.layer),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

  layer(server, { buildPerTest: true })(database.name, (it) => {
    it.effect(
      "keeps a reminder exception on the original series and clears it on calendar deletion",
      () =>
        Effect.gen(function* () {
          const { calendars, events } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { calendarId: "home", uid: "series" };
          const newId = "following";

          const createCalendar = {
            value: calendar({ id: params.calendarId }),
            source: "local" as const,
            ownerId: null,
          };

          const original = event({
            ...params,
            start: utc("2026-01-01T09:00:00Z"),
            rrule: { freq: "DAILY", count: 4 },
          });

          const create = { event: original, overrides: [] };
          yield* calendars.create({ payload: createCalendar });
          const saved = yield* events.create({ params, payload: create });

          const exception = yield* events.setReminderException({
            params,
            payload: { allowed: true, version: null, eventVersion: saved.version },
          });

          yield* events.edit({
            params,
            payload: {
              timeZone: "UTC",
              version: saved.version,
              edit: {
                scope: "following",
                recurrenceId: utc("2026-01-03T09:00:00Z"),
                patch: { title: "Split" },
                newUid: newId,
              },
            },
          });

          const splitOriginal = yield* events.getReminderException({ params });
          assert.equal(splitOriginal.version, exception.version);
          assert.isTrue(splitOriginal.allowed);
          const following = { ...params, uid: newId };
          assert.isFalse((yield* events.getReminderException({ params: following })).allowed);

          const cancelled = yield* events.update({
            params,
            payload: {
              version: splitOriginal.eventVersion,
              value: { event: { ...original, status: "cancelled" }, overrides: [] },
            },
          });

          const cleared = yield* events.setReminderException({
            params,
            payload: { ...splitOriginal, eventVersion: cancelled.version, allowed: false },
          });

          assert.isFalse(cleared.allowed);
          assert.instanceOf(
            yield* events
              .setReminderException({ params, payload: { ...cleared, allowed: true } })
              .pipe(Effect.flip),
            InvalidCalendarRequest,
          );

          const stored = yield* calendars.get({ params });
          yield* calendars.remove({ params, query: { version: stored.version } });
          yield* calendars.create({ payload: createCalendar });

          const allDay = yield* events.create({
            params,
            payload: { ...create, event: { ...original, start: date("2026-01-01") } },
          });

          const unset = { allowed: false, version: null, eventVersion: allDay.version };
          assert.deepEqual(yield* events.getReminderException({ params }), unset);
          assert.instanceOf(
            yield* events
              .setReminderException({ params, payload: { ...unset, allowed: true } })
              .pipe(Effect.flip),
            InvalidCalendarRequest,
          );
        }),
    );

    it.effect("versions travel separately, retries writes and drops it on guarded deletion", () =>
      Effect.gen(function* () {
        const { calendars, events, changes: feed } = yield* HttpApiClient.make(FridgedoorApi);
        const params = { calendarId: "home", uid: "appointment" };

        const calendarPayload = {
          value: calendar({ id: params.calendarId }),
          source: "local" as const,
          ownerId: null,
        };

        const payload = {
          event: event({ calendarId: params.calendarId, uid: params.uid }),
          overrides: [],
        };

        yield* calendars.create({ payload: calendarPayload });
        const created = yield* events.create({ params, payload });
        const unset = { travelMinutes: null, version: null, eventVersion: created.version };
        assert.deepEqual(yield* events.getTravel({ params }), unset);
        assert.deepEqual(yield* events.setTravel({ params, payload: unset }), unset);

        const request = { params, payload: { ...unset, travelMinutes: 25 } };
        const put = HttpClientRequest.put("/api/calendars/home/events/appointment/travel");

        for (const travelMinutes of [0, 10.5, 1441]) {
          const response = yield* HttpClient.execute(
            put.pipe(HttpClientRequest.bodyJsonUnsafe({ ...unset, travelMinutes })),
          );

          assert.equal(response.status, 400);
        }

        const changes = yield* feed.stream();

        const received = yield* changes.pipe(
          Stream.tap((change) =>
            change === "ready"
              ? Effect.gen(function* () {
                  const [first, duplicate] = yield* Effect.all(
                    [events.setTravel(request), events.setTravel(request)],
                    { concurrency: "unbounded" },
                  );

                  assert.deepEqual(first, duplicate);
                  assert.isString(first.version);
                })
              : Effect.void,
          ),
          Stream.take(2),
          Stream.runCollect,
        );

        assert.deepEqual(received, ["ready", "changed"]);

        const saved = yield* events.getTravel({ params });
        assert.equal(saved.travelMinutes, 25);
        assert.deepEqual(yield* events.get({ params }), created);

        const change = (travelMinutes: number) =>
          events.setTravel({ params, payload: { ...saved, travelMinutes } });

        const attempts = yield* Effect.all([Effect.result(change(30)), Effect.result(change(45))], {
          concurrency: "unbounded",
        });

        assert.equal(attempts.filter(Result.isSuccess).length, 1);
        assert.deepEqual(
          attempts.filter(Result.isFailure).map((attempt) => attempt.failure),
          [conflict],
        );

        const current = yield* events.getTravel({ params });
        assert.notEqual(current.version, saved.version);
        assert.deepEqual(yield* events.setTravel(request).pipe(Effect.flip), conflict);

        const edited = yield* events.update({
          params,
          payload: {
            value: { ...payload, event: { ...payload.event, start: utc("2026-01-01T11:00:00Z") } },
            version: created.version,
          },
        });

        assert.deepEqual(
          yield* events
            .setTravel({ params, payload: { ...current, travelMinutes: 10 } })
            .pipe(Effect.flip),
          conflict,
        );
        assert.deepEqual(
          yield* events.remove({ params, query: { version: created.version } }).pipe(Effect.flip),
          conflict,
        );
        assert.deepEqual(yield* events.getTravel({ params }), {
          ...current,
          eventVersion: edited.version,
        });

        const [departure] = yield* events.departures({ query: utcRange });
        assert.equal(
          departure?.departureInstant,
          current.travelMinutes === 30 ? "2026-01-01T10:30:00Z" : "2026-01-01T10:15:00Z",
        );

        const allDay = yield* events.update({
          params,
          payload: {
            value: { ...payload, event: { ...payload.event, start: date("2026-01-01") } },
            version: edited.version,
          },
        });

        assert.deepEqual(yield* events.departures({ query: utcRange }), []);

        const clear = {
          params,
          payload: { ...current, eventVersion: allDay.version, travelMinutes: null },
        };

        const cleared = yield* events.setTravel(clear);
        assert.notEqual(cleared.version, current.version);
        assert.deepEqual(yield* events.setTravel(clear), cleared);
        assert.instanceOf(
          yield* events
            .setTravel({ params, payload: { ...cleared, travelMinutes: 5 } })
            .pipe(Effect.flip),
          InvalidCalendarRequest,
        );

        yield* events.remove({ params, query: { version: allDay.version } });
        assert.deepEqual(
          yield* events.getTravel({ params }).pipe(Effect.flip),
          new NotFound({ id: params.uid }),
        );
        const recreated = yield* events.create({ params, payload });
        const fresh = { ...unset, eventVersion: recreated.version };
        assert.deepEqual(yield* events.getTravel({ params }), fresh);
        yield* events.setTravel({ params, payload: { ...fresh, travelMinutes: 60 } });

        const storedCalendar = yield* calendars.get({ params });
        yield* calendars.remove({ params, query: { version: storedCalendar.version } });
        yield* calendars.create({ payload: calendarPayload });
        const newEvent = yield* events.create({ params, payload });
        assert.deepEqual(yield* events.getTravel({ params }), {
          ...unset,
          eventVersion: newEvent.version,
        });
      }),
    );

    it.effect(
      "uses actual starts, elapsed minutes, half-open departure windows and calendar ownership",
      () =>
        Effect.gen(function* () {
          const { calendars, members, events } = yield* HttpApiClient.make(FridgedoorApi);
          const timeZone = "America/Los_Angeles";
          const recurring = { calendarId: "home", uid: "appointment" };
          const separate = { calendarId: "other", uid: recurring.uid };
          const morning = { calendarId: "home", uid: "ride" };

          for (const id of ["home", "other"]) {
            yield* members.create({ payload: { id, name: id, colour: "blue" } });
            yield* calendars.create({
              payload: { value: calendar({ id }), source: "local", ownerId: id },
            });
          }

          const seed = Effect.fn(function* (
            value: ReturnType<typeof event>,
            travelMinutes: number,
          ) {
            const params = { calendarId: value.calendarId, uid: value.uid };

            const saved = yield* events.create({
              params,
              payload: { event: value, overrides: [] },
            });

            yield* events.setTravel({
              params,
              payload: { version: null, eventVersion: saved.version, travelMinutes },
            });

            return saved;
          });

          const series = yield* seed(
            event({
              ...recurring,
              start: zoned("2026-03-07T03:15:00", timeZone),
              rrule: { freq: "DAILY", count: 4 },
            }),
            60,
          );

          yield* seed(event({ ...separate, start: utc("2026-03-08T11:00:00Z") }), 10);
          yield* seed(event({ ...morning, start: zoned("2026-03-09T00:30:00", timeZone) }), 45);

          const original = zoned("2026-03-09T03:15:00", timeZone);

          const [moved] = yield* events.edit({
            params: recurring,
            payload: {
              version: series.version,
              timeZone,
              edit: {
                scope: "this",
                recurrenceId: original,
                patch: { start: zoned("2026-03-09T00:20:00", timeZone) },
              },
            },
          });

          assert.isDefined(moved);
          yield* events.edit({
            params: recurring,
            payload: {
              version: moved.version,
              timeZone,
              edit: {
                scope: "this",
                recurrenceId: zoned("2026-03-10T03:15:00", timeZone),
                patch: null,
              },
            },
          });

          const query = {
            from: "2026-03-08T00:00:00-08:00",
            to: "2026-03-09T00:00:00-07:00",
            timeZone,
          };

          const all = yield* events.departures({ query });
          assert.deepEqual(
            all.map(({ occurrence, departureInstant, travelMinutes }) => [
              occurrence.event.calendarId,
              occurrence.uid,
              departureInstant,
              travelMinutes,
            ]),
            [
              ["home", "appointment", "2026-03-08T09:15:00Z", 60],
              ["other", "appointment", "2026-03-08T10:50:00Z", 10],
              ["home", "appointment", "2026-03-09T06:20:00Z", 60],
              ["home", "ride", "2026-03-09T06:45:00Z", 45],
            ],
          );

          const actualStarts = yield* events.occurrences({
            query: { ...query, to: "2026-03-10T00:00:00-07:00" },
          });

          const movedOccurrence = actualStarts.find((item) => item.overridden);
          const [dstDeparture, , movedDeparture, earlyDeparture] = all;
          assert.isDefined(dstDeparture);
          assert.isDefined(movedDeparture);
          assert.isDefined(earlyDeparture);
          assert.deepEqual(movedOccurrence?.recurrenceId, original);
          assert.deepEqual(movedDeparture.occurrence, movedOccurrence);
          assert.deepEqual(
            yield* events.departures({
              query: { ...query, members: ["home"], calendars: ["home", "other"] },
            }),
            [dstDeparture, movedDeparture, earlyDeparture],
          );
          assert.deepEqual(
            yield* events.departures({
              query: { ...query, members: ["home"], calendars: ["other"] },
            }),
            [],
          );

          const ids = [...Array.from({ length: 199 }, (_, i) => String(i)), "home"];

          for (const filters of [
            { members: ids },
            { calendars: ids },
            { members: ids, calendars: ids },
          ]) {
            assert.deepEqual(yield* events.departures({ query: { ...query, ...filters } }), [
              dstDeparture,
              movedDeparture,
              earlyDeparture,
            ]);
          }

          const boundary = { from: "2026-03-09T06:20:00Z", to: "2026-03-09T06:45:00Z", timeZone };
          assert.deepEqual(yield* events.departures({ query: boundary }), [movedDeparture]);
          assert.deepEqual(
            yield* events.departures({ query: { ...boundary, to: boundary.from } }),
            [],
          );
          assert.deepEqual(
            yield* events.departures({
              query: { ...query, from: query.to, to: "2026-03-11T00:00:00-07:00" },
            }),
            [],
          );
          assert.instanceOf(
            yield* events
              .departures({ query: { ...boundary, from: boundary.to, to: boundary.from } })
              .pipe(Effect.flip),
            InvalidCalendarRequest,
          );

          yield* calendars.create({
            payload: { value: calendar({ id: "dense" }), source: "local", ownerId: null },
          });
          yield* seed(event({ calendarId: "dense", rrule: { freq: "SECONDLY" } }), 1);

          const dense = yield* events.departures({
            query: {
              calendars: ["dense"],
              from: "2026-01-01T08:59:00Z",
              to: "2026-01-01T08:59:02Z",
              timeZone: "UTC",
            },
          });

          assert.deepEqual(
            dense.map((item) => item.departureInstant),
            ["2026-01-01T08:59:00Z", "2026-01-01T08:59:01Z"],
          );
        }),
    );

    it.effect(
      "keeps subscription overlays local and discards them when a snapshot removes the UID",
      () =>
        Effect.gen(function* () {
          const { calendars, events } = yield* HttpApiClient.make(FridgedoorApi);
          const params = { calendarId: "feed", uid: "appointment" };

          const snapshot = (revision: number, ...entries: ReadonlyArray<string>) => {
            fake.replies.set(googleUrl, {
              kind: "snapshot",
              body: ics(...entries),
              etag: `"${revision}"`,
            });
          };

          snapshot(1, vevent(params.uid, "Synthetic appointment"));

          const feed = yield* calendars.create({
            payload: {
              value: calendar({ id: params.calendarId }),
              source: "ics",
              ownerId: null,
              url: googleUrl,
            },
          });

          const requestCount = fake.requests.length;
          const imported = yield* events.get({ params });
          const before = yield* calendars.exportIcs({ params });

          const saved = yield* events.setTravel({
            params,
            payload: { travelMinutes: 20, version: null, eventVersion: imported.version },
          });

          const exception = yield* events.getReminderException({ params });
          assert.deepEqual(exception, {
            allowed: false,
            version: null,
            eventVersion: imported.version,
          });
          const exceptionRequest = { params, payload: { ...exception, allowed: true } };
          const flagged = yield* events.setReminderException(exceptionRequest);
          assert.deepEqual(yield* events.setReminderException(exceptionRequest), flagged);
          assert.deepEqual(yield* events.getTravel({ params }), saved);
          assert.equal(fake.requests.length, requestCount);
          assert.equal((yield* calendars.get({ params })).version, feed.version);
          assert.equal(yield* calendars.exportIcs({ params }), before);
          assert.deepEqual(yield* events.get({ params }), imported);
          assert.instanceOf(
            yield* events
              .remove({ params, query: { version: imported.version } })
              .pipe(Effect.flip),
            ReadOnlyCalendar,
          );

          snapshot(
            2,
            vevent(params.uid, "Rescheduled").replace("20260101T090000Z", "20260101T100000Z"),
          );
          yield* calendars.refresh({ params });
          const refreshedException = yield* events.getReminderException({ params });
          assert.isTrue(refreshedException.allowed);
          assert.equal(refreshedException.version, flagged.version);
          assert.instanceOf(
            yield* events.setReminderException(exceptionRequest).pipe(Effect.flip),
            Conflict,
          );
          const refreshed = yield* events.get({ params });
          assert.deepEqual(yield* events.getTravel({ params }), {
            ...saved,
            eventVersion: refreshed.version,
          });
          const [departure] = yield* events.departures({ query: utcRange });
          assert.equal(departure?.departureInstant, "2026-01-01T09:40:00Z");

          snapshot(3);
          yield* calendars.refresh({ params });
          assert.instanceOf(yield* events.getTravel({ params }).pipe(Effect.flip), NotFound);
          assert.deepEqual(yield* events.departures({ query: utcRange }), []);

          snapshot(4, vevent(params.uid, "Reappeared"));
          yield* calendars.refresh({ params });
          assert.deepEqual(yield* events.getReminderException({ params }), {
            allowed: false,
            version: null,
            eventVersion: (yield* events.get({ params })).version,
          });
          assert.deepEqual(yield* events.getTravel({ params }), {
            travelMinutes: null,
            version: null,
            eventVersion: (yield* events.get({ params })).version,
          });
        }),
    );
  });
}
