import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { DateValue } from "@fridgedoor/calendar/model";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { OnceSchedule } from "@fridgedoor/domain/tasks";
import { ConfigProvider, Effect, Layer } from "effect";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../src/api.ts";
import { DemoInitialization, initializeDemoData } from "../src/demo-data.ts";
import { HouseholdCalendarStore } from "../src/calendars/store.ts";
import { MemberStore } from "../src/members/store.ts";
import { demoInitializationTable } from "../src/migrations/index.ts";
import { PreparationLinksFollowReorders } from "../src/departure-preparation/store.ts";
import { TaskStore } from "../src/tasks/store.ts";
import { layerUrl } from "../src/node/database.ts";
import { IcsFeedPolicyLive } from "../src/node/ics-feed-network.ts";
import { NodeSyncScheduler } from "../src/node/sync-driver.ts";
import { isolatedPostgresUrl } from "./isolated-postgres.ts";

const pgUrl = process.env["TEST_DATABASE_URL"];

const isolatedDatabase = (pg: string | undefined) =>
  Effect.gen(function* () {
    if (pg === undefined) {
      const directory = yield* Effect.acquireRelease(
        Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-demo-test-"))),
        (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
      );

      return join(directory, "household.sqlite");
    }

    return yield* isolatedPostgresUrl(pg);
  });

const server = (
  url: string,
  demo?: "true" | "false" | "skip",
  timeZone?: string,
  preview?: "true" | "backfill",
) => {
  const initialization = demo === "skip" ? Layer.empty : DemoInitialization;

  return HttpRouter.serve(apiLayer(NodeSyncScheduler), {
    disableListenLog: true,
    disableLogger: true,
  }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive]),
    Layer.provide(initialization.pipe(Layer.provideMerge(layerUrl(url)))),
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({
          FRIDGEDOOR_DEMO_DATA: demo === "skip" ? undefined : demo,
          FRIDGEDOOR_DEMO_TIME_ZONE: timeZone,
          FRIDGEDOOR_PREVIEW_CALENDAR: preview,
        }),
      ),
    ),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );
};

const now = Date.parse("2026-12-04T03:00:00Z");

const today = {
  timeZone: "America/Los_Angeles",
  from: "2026-12-03T08:00:00Z",
  to: "2026-12-04T08:00:00Z",
};

const readHousehold = Effect.gen(function* () {
  const client = yield* HttpApiClient.make(FridgedoorApi);

  return {
    members: yield* client.members.list(),
    calendars: yield* client.calendars.list(),
    calendarOccurrences: yield* client.events.occurrences({ query: today }),
    tasks: yield* client.tasks.list(),
    views: yield* client.taskViews.list(),
    occurrences: yield* client.tasks.occurrences({ query: today }),
  };
});

const taskStore = TaskStore.layer.pipe(Layer.provide(PreparationLinksFollowReorders));

describe.each(
  pgUrl === undefined
    ? ([["sqlite", undefined]] as const)
    : ([
        ["sqlite", undefined],
        ["pg", pgUrl],
      ] as const),
)("%s demo data", (_, pg) => {
  it.effect("copies the public schedule once without a Google connection or write access", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      const params = { calendarId: "demo-google-preview" };

      const read = Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const calendar = yield* client.calendars.get({ params });
        assert.deepEqual(calendar, {
          value: {
            id: params.calendarId,
            name: "Google test · snapshot",
            timeZone: today.timeZone,
            colour: "#087c82",
          },
          ownerId: null,
          source: "google",
          version: calendar.version,
        });
        const events = yield* client.events.list({ params });
        assert.lengthOf(events, 61);
        const [first] = events;
        assert.isDefined(first);

        const occurrences = yield* client.events.occurrences({
          query: {
            from: "2026-12-25T08:00:00Z",
            to: "2027-04-30T07:00:00Z",
            timeZone: today.timeZone,
            calendars: [params.calendarId],
          },
        });

        assert.lengthOf(occurrences, 792);
        const camp = occurrences.find(({ event }) => event.title === "Stargazing campout");
        assert.include(camp, {
          startInstant: "2027-03-14T03:00:00Z",
          endInstant: "2027-03-14T15:00:00Z",
        });
        const trip = occurrences.find(({ event }) => event.title === "Spring break");
        assert.equal(trip?.start.value, "2027-03-29");
        assert.equal(trip?.end.value, "2027-04-03");
        assert.isFalse(occurrences.some(({ event }) => event.title === "FD E2E Test"));
        const write = yield* Effect.flip(client.events.create({ params, payload: first.value }));
        assert.equal(write._tag, "ReadOnlyCalendar");

        const rename = yield* Effect.flip(
          client.calendars.update({
            params,
            payload: { ...calendar, value: { ...calendar.value, name: "Renamed" } },
          }),
        );

        assert.equal(rename._tag, "InvalidCalendarRequest");
        const refresh = yield* Effect.flip(client.calendars.refresh({ params }));
        assert.equal(refresh._tag, "InvalidCalendarRequest");

        const removal = yield* Effect.flip(
          client.calendars.remove({ params, query: { version: calendar.version } }),
        );

        assert.equal(removal._tag, "InvalidCalendarRequest");

        return calendar.version;
      });

      const start = () => read.pipe(Effect.provide(server(url, "true", "Asia/Tokyo", "true")));
      const version = yield* start();
      assert.equal(yield* start(), version);
    }),
  );

  it.effect("includes the snapshot alongside all four calendars on a fresh main demo", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      yield* TestClock.setTime(now);

      const start = () =>
        readHousehold.pipe(Effect.provide(server(url, "true", undefined, "backfill")));

      const household = yield* start();
      assert.lengthOf(household.calendars, 5);
      assert.include(
        household.calendars.map(({ value }) => value.id),
        "demo-google-preview",
      );
      assert.deepEqual(yield* start(), household);
    }),
  );

  it.effect("adds only the snapshot to the long-lived demo and preserves its data on restart", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      yield* TestClock.setTime(now);
      const original = yield* readHousehold.pipe(Effect.provide(server(url, "true")));

      yield* Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        for (const { value, version } of original.calendars) {
          yield* client.calendars.remove({ params: { calendarId: value.id }, query: { version } });
        }
      }).pipe(Effect.provide(server(url, "true")));

      const before = { ...original, calendars: [], calendarOccurrences: [] };

      const start = (demo: "true" | "false", preview: "true" | "backfill") =>
        readHousehold.pipe(Effect.provide(server(url, demo, undefined, preview)));

      assert.deepEqual(yield* start("true", "true"), before);
      assert.deepEqual(yield* start("false", "backfill"), before);
      const after = yield* start("true", "backfill");
      assert.deepEqual({ ...after, calendars: [] }, before);
      assert.lengthOf(after.calendars, 1);
      assert.equal(after.calendars[0]?.value.id, "demo-google-preview");
      assert.equal(after.calendars[0]?.source, "google");
      assert.deepEqual(yield* start("true", "backfill"), after);

      const events = yield* Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        return yield* client.events.list({ params: { calendarId: "demo-google-preview" } });
      }).pipe(Effect.provide(server(url, "true", undefined, "backfill")));

      assert.lengthOf(events, 61);
    }),
  );

  it.effect("preserves an existing local calendar with the snapshot ID", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      yield* TestClock.setTime(now);

      const before = yield* Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        yield* client.calendars.create({
          payload: {
            value: {
              id: "demo-google-preview",
              name: "Existing",
              colour: "navy",
              timeZone: today.timeZone,
            },
            source: "local",
            ownerId: null,
          },
        });

        return yield* readHousehold;
      }).pipe(Effect.provide(server(url, "true")));

      assert.deepEqual(
        yield* readHousehold.pipe(Effect.provide(server(url, "true", undefined, "backfill"))),
        before,
      );
    }),
  );

  it.effect("keeps a non-demo household empty even if the snapshot flag is present", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);

      const household = yield* readHousehold.pipe(
        Effect.provide(server(url, "false", undefined, "true")),
      );

      assert.isEmpty(household.calendars);
    }),
  );

  it.effect("seeds once, reads today's occurrences, and never restores removed seed data", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      yield* TestClock.setTime(now);
      const seeded = yield* readHousehold.pipe(Effect.provide(server(url, "true")));

      assert.deepEqual(
        seeded.members.map(({ name }) => name),
        ["Jules", "Kit", "Robin"],
      );
      assert.deepEqual(
        seeded.views.map(({ name }) => name),
        ["By person", "By time of day"],
      );
      assert.lengthOf(seeded.tasks, 6);
      assert.lengthOf(seeded.occurrences, 6);
      assert.strictEqual(
        seeded.occurrences.every(({ day }) => day === "2026-12-03"),
        true,
      );
      assert.lengthOf(
        seeded.occurrences.flatMap(({ slots }) => slots.filter(({ status }) => status === "done")),
        2,
      );
      assert.deepEqual(
        seeded.calendars.map(({ value, ownerId, source }) => ({
          id: value.id,
          timeZone: value.timeZone,
          ownerId,
          source,
        })),
        [
          { id: "demo-family-calendar", timeZone: today.timeZone, ownerId: null, source: "local" },
          {
            id: "demo-jules-calendar",
            timeZone: today.timeZone,
            ownerId: "demo-jules",
            source: "local",
          },
          {
            id: "demo-kit-calendar",
            timeZone: today.timeZone,
            ownerId: "demo-kit",
            source: "local",
          },
          {
            id: "demo-robin-calendar",
            timeZone: today.timeZone,
            ownerId: "demo-robin",
            source: "local",
          },
        ],
      );
      assert.sameMembers(
        seeded.calendarOccurrences.map(({ event }) => event.title),
        [
          "Library book swap",
          "Family dinner",
          "Morning walk",
          "Community garden",
          "Reading challenge",
          "Piano practice",
        ],
      );
      assert.include(
        seeded.calendarOccurrences.find(({ uid }) => uid === "demo-library-swap")?.event,
        {
          location: "Neighborhood library",
          description: "Bring a book to trade from the basket by the door.",
        },
      );

      yield* TestClock.setTime(Date.parse("2026-12-05T03:00:00Z"));

      const restarted = yield* Effect.gen(function* () {
        yield* TestClock.setTime(now);

        return yield* readHousehold;
      }).pipe(Effect.provide(server(url, "true")));

      assert.deepEqual(restarted, seeded);

      yield* Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        for (const { value, version } of seeded.calendars) {
          yield* client.calendars.remove({ params: { calendarId: value.id }, query: { version } });
        }

        for (const { id, version } of seeded.members) {
          yield* client.members.remove({ params: { memberId: id }, query: { version } });
        }

        for (const { id, version } of seeded.tasks) {
          yield* client.tasks.remove({ params: { taskId: id }, query: { version } });
        }
      }).pipe(Effect.provide(server(url, "true")));

      const cleared = yield* readHousehold.pipe(Effect.provide(server(url, "true")));
      assert.deepEqual(cleared.members, []);
      assert.deepEqual(cleared.tasks, []);
      assert.deepEqual(cleared.calendars, []);
      assert.deepEqual(cleared.calendarOccurrences, []);
    }),
  );

  it.effect("expands all-day and timed series in the configured zone across a DST change", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      const timeZone = "Europe/Berlin";
      yield* TestClock.setTime(Date.parse("2026-03-27T23:30:00Z"));

      yield* Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        const weekend = yield* client.events.occurrences({
          query: {
            timeZone,
            from: "2026-03-26T23:00:00Z",
            to: "2026-03-29T22:00:00Z",
            members: ["demo-kit"],
          },
        });

        assert.deepEqual(
          weekend.map((occurrence) =>
            "startInstant" in occurrence
              ? [occurrence.uid, occurrence.startInstant, occurrence.endInstant]
              : [occurrence.uid, occurrence.start.value, occurrence.end.value],
          ),
          [
            ["demo-reading-challenge", "2026-03-28", "2026-03-29"],
            ["demo-piano-practice", "2026-03-28T15:00:00Z", "2026-03-28T15:30:00Z"],
            ["demo-reading-challenge", "2026-03-29", "2026-03-30"],
            ["demo-piano-practice", "2026-03-29T14:00:00Z", "2026-03-29T14:30:00Z"],
          ],
        );

        const nextWeek = yield* client.events.occurrences({
          query: {
            timeZone,
            from: "2026-04-03T22:00:00Z",
            to: "2026-04-04T22:00:00Z",
            calendars: ["demo-family-calendar"],
          },
        });

        assert.deepEqual(
          nextWeek
            .filter(({ uid }) => uid === "demo-library-swap")
            .map(({ start, end }) => [start, end]),
          [[DateValue.make({ value: "2026-04-04" }), DateValue.make({ value: "2026-04-05" })]],
        );
      }).pipe(Effect.provide(server(url, "true", timeZone)));
    }),
  );

  it.effect("rolls back the first member and the initialization marker before retrying", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      yield* TestClock.setTime(now);
      const failure = new Error("Interrupted demo write");

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const memberStore = yield* MemberStore;
        const markers = sql`SELECT id FROM ${sql(demoInitializationTable)}`;

        const result = yield* initializeDemoData.pipe(
          Effect.provideService(MemberStore, {
            ...memberStore,
            create: (id, details) =>
              id === "demo-robin"
                ? memberStore.create(id, details)
                : Effect.gen(function* () {
                    assert.deepEqual(
                      (yield* memberStore.list()).map(({ id }) => id),
                      ["demo-robin"],
                    );
                    assert.deepEqual(yield* markers, [{ id: 1 }]);

                    return yield* Effect.die(failure);
                  }),
          }),
          Effect.catchDefect((defect) => Effect.succeed(defect)),
        );

        assert.strictEqual(result, failure);
        assert.deepEqual(yield* memberStore.list(), []);
        assert.deepEqual(yield* markers, []);
        yield* initializeDemoData;
        assert.lengthOf(yield* memberStore.list(), 3);
        assert.deepEqual(yield* markers, [{ id: 1 }]);
      }).pipe(
        Effect.provide(
          Layer.merge(
            Layer.mergeAll(HouseholdCalendarStore.layer, MemberStore.layer, taskStore).pipe(
              Layer.provideMerge(layerUrl(url)),
            ),
            ConfigProvider.layer(ConfigProvider.fromUnknown({ FRIDGEDOOR_DEMO_DATA: "true" })),
          ),
        ),
      );
    }),
  );

  it.effect("rolls back calendar and household writes and the marker before retrying", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      yield* TestClock.setTime(now);
      const failure = new Error("Interrupted demo write");

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const householdCalendars = yield* HouseholdCalendarStore;
        const memberStore = yield* MemberStore;
        const store = yield* CalendarStore;
        const tasks = yield* TaskStore;
        const markers = sql`SELECT id FROM ${sql(demoInitializationTable)}`;

        const result = yield* initializeDemoData.pipe(
          Effect.provideService(CalendarStore, {
            ...store,
            createEvent: (series) =>
              series.event.uid !== "demo-piano-practice"
                ? store.createEvent(series)
                : Effect.gen(function* () {
                    const events = yield* store.listEvents(series.event.calendarId);
                    assert.deepEqual(
                      events.map(({ value }) => value.event.uid),
                      ["demo-reading-challenge"],
                    );
                    assert.deepEqual(yield* markers, [{ id: 1 }]);

                    return yield* Effect.die(failure);
                  }),
          }),
          Effect.catchDefect((defect) => Effect.succeed(defect)),
        );

        assert.strictEqual(result, failure);
        assert.deepEqual(yield* memberStore.list(), []);
        assert.deepEqual(yield* tasks.listTasks(), []);
        assert.deepEqual(yield* householdCalendars.list(), []);
        assert.deepEqual(yield* store.occurrences(today), []);
        assert.deepEqual(yield* markers, []);
        yield* initializeDemoData;
        assert.lengthOf(yield* memberStore.list(), 3);
        assert.lengthOf(yield* store.occurrences(today), 6);
        assert.deepEqual(yield* markers, [{ id: 1 }]);
      }).pipe(
        Effect.provide(
          Layer.merge(
            Layer.mergeAll(HouseholdCalendarStore.layer, MemberStore.layer, taskStore).pipe(
              Layer.provideMerge(layerUrl(url)),
            ),
            ConfigProvider.layer(ConfigProvider.fromUnknown({ FRIDGEDOOR_DEMO_DATA: "true" })),
          ),
        ),
      );
    }),
  );

  it.effect.each(["members", "calendars", "tasks"] as const)(
    "preserves existing %s and records the decision",
    (kind) =>
      Effect.gen(function* () {
        const url = yield* isolatedDatabase(pg);
        yield* TestClock.setTime(now);

        yield* Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);

          if (kind === "members") {
            yield* client.members.create({
              payload: { id: "existing", name: "Leslie", colour: "navy" },
            });
          } else if (kind === "calendars") {
            yield* client.calendars.create({
              payload: {
                value: {
                  id: "existing",
                  name: "Personal",
                  colour: "navy",
                  timeZone: today.timeZone,
                },
                source: "local",
                ownerId: null,
              },
            });
          } else {
            yield* client.tasks.create({
              payload: {
                id: "existing",
                title: "Bring in the mail",
                position: 0,
                completion: "any",
                assignees: [],
                partsOfDay: [],
                schedule: OnceSchedule.make({}),
              },
            });
          }
        }).pipe(Effect.provide(server(url, "skip")));

        const original = yield* readHousehold.pipe(Effect.provide(server(url, "skip")));
        assert.deepEqual(yield* readHousehold.pipe(Effect.provide(server(url, "true"))), original);
      }),
  );

  it.effect.each([undefined, "false"] as const)(
    "keeps the database empty on later opt-in when demo configuration was %s",
    (demo) =>
      Effect.gen(function* () {
        const url = yield* isolatedDatabase(pg);
        const empty = yield* readHousehold.pipe(Effect.provide(server(url, demo)));
        assert.deepEqual(empty.members, []);
        assert.deepEqual(empty.calendars, []);
        assert.deepEqual(empty.calendarOccurrences, []);
        assert.deepEqual(yield* readHousehold.pipe(Effect.provide(server(url, "true"))), empty);
        assert.deepEqual(
          yield* readHousehold.pipe(Effect.provide(server(url, "true", undefined, "backfill"))),
          empty,
        );
      }),
  );
});
