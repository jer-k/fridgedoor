import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { calendar, date, event, utc } from "@fridgedoor/calendar/testing";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { defaultReminderOptions } from "@fridgedoor/domain/reminders";
import { OnceSchedule } from "@fridgedoor/domain/tasks";
import { Conflict } from "@fridgedoor/domain/shared";
import { Clock, Effect, Layer, Result } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpClient, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { Migrator, SqlClient } from "effect/sql";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../../src/api.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { displaysTable, migrations, tasksTable } from "../../src/migrations/index.ts";
import { clientLayer, layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const uuid = SecureRandom.uuidV4Unsafe;

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const client = HttpApiClient.make(FridgedoorApi);

const displayZone = { timeZone: "America/New_York" };

const utcZone = { timeZone: "UTC" };

const settings = { ...defaultReminderOptions, enabled: true, version: 0 };

const sqlite = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-reminders-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(Effect.map((dir) => join(dir, "home.sqlite")));

const pg = process.env["TEST_DATABASE_URL"];

function testServer(url: string, first: string) {
  let current = Date.parse(first);

  const clock = Layer.unwrap(
    Effect.gen(function* () {
      const base = yield* Clock.Clock;
      const nanos = () => BigInt(current) * 1_000_000n;

      const clock: Clock.Clock = {
        sleep: (duration) => base.sleep(duration),
        monotonicTimeNanos: base.monotonicTimeNanos,
        monotonicTimeNanosUnsafe: () => base.monotonicTimeNanosUnsafe(),
        currentTimeMillis: Effect.sync(() => current),
        currentTimeMillisUnsafe: () => current,
        currentTimeNanos: Effect.sync(nanos),
        currentTimeNanosUnsafe: nanos,
      };

      return HttpRouter.serve(
        apiLayer(scheduler).pipe(Layer.provide(Layer.succeed(Clock.Clock, clock))),
        {
          disableListenLog: true,
          disableLogger: true,
          middleware: Effect.provideService(Clock.Clock, clock),
        },
      );
    }),
  );

  return {
    server: clock.pipe(
      Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
      Layer.provideMerge(NodeHttpServer.layerTest),
    ),
    setTime: (next: string) => {
      current = Date.parse(next);
    },
  };
}

const beforeReminders = Migrator.make({})({
  loader: Migrator.fromRecord(
    Object.fromEntries(
      Object.entries(migrations).filter(([name]) => Number.parseInt(name, 10) < 30),
    ),
  ),
  table: "fridgedoor_migrations",
});

const summerMorning = "2026-06-01T09:00:00.127Z";

describe.each([
  { dialect: "SQLite", database: sqlite },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", database: isolatedPostgresUrl(pg) }]),
])("Reminders HTTP on $dialect", ({ database }) => {
  it.effect("keeps a dismissal across renames but releases it when the task ID is reused", () =>
    Effect.gen(function* () {
      const url = yield* database;
      const params = { id: uuid() };
      const taskId = "reused";

      const data = {
        title: "Water herbs",
        schedule: OnceSchedule.make({}),
        partsOfDay: [],
        completion: "any" as const,
        position: 0,
      };

      const details = { ...data, assignees: [] };
      const version = uuid();
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`INSERT INTO ${sql(tasksTable)} (id, data, version)
          VALUES (${taskId}, ${JSON.stringify(data)}, ${version})`;
      }).pipe(Effect.provide(layerUrl(url)));

      const { dismiss, receipt, before } = yield* Effect.gen(function* () {
        const { reminders } = yield* client;
        yield* reminders.updateSettings({ params, payload: settings });
        const list = reminders.list({ params, query: utcZone });
        const [before] = (yield* list).items;
        assert.isDefined(before);

        const dismiss = {
          params: { ...params, reminderId: before.reminderId },
          query: utcZone,
          payload: { version: null, operationId: uuid(), action: "dismiss" as const },
        };

        const receipt = yield* reminders.act(dismiss);

        return { dismiss, receipt, before };
      }).pipe(Effect.provide(testServer(url, summerMorning).server));

      const renamed = { ...data, title: "Water basil" };
      const nextVersion = uuid();
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`UPDATE ${sql(tasksTable)} SET data = ${JSON.stringify(renamed)}, version = ${nextVersion}
          WHERE id = ${taskId}`;
      }).pipe(Effect.provide(clientLayer(url)));
      yield* Effect.gen(function* () {
        const { tasks, reminders } = yield* client;
        const list = reminders.list({ params, query: utcZone });
        assert.deepEqual((yield* list).items, []);
        yield* tasks.reorder({ payload: [{ id: taskId, version: nextVersion, position: 2 }] });
        const task = yield* tasks.get({ params: { taskId } });
        assert.equal(task.title, renamed.title);
        assert.notEqual(task.version, nextVersion);
        assert.deepEqual((yield* list).items, []);
        yield* tasks.remove({ params: { taskId }, query: { version: task.version } });
        yield* tasks.create({ payload: { ...details, id: taskId, title: "Feed fish" } });
        const [replacement] = (yield* list).items;
        assert.isDefined(replacement);
        assert.equal(replacement.title, "Feed fish");
        assert.notEqual(replacement.reminderId, before.reminderId);
        assert.deepEqual(yield* reminders.act(dismiss), receipt);

        const stale = yield* Effect.result(
          reminders.act({
            ...dismiss,
            payload: { ...dismiss.payload, operationId: uuid() },
          }),
        );

        assert.isTrue(Result.isFailure(stale) && stale.failure instanceof Conflict);
        assert.deepEqual((yield* list).items, [replacement]);
      }).pipe(Effect.provide(testServer(url, summerMorning).server));
    }),
  );

  it.effect(
    "upgrades a populated display, serializes actions and replays an expired snooze after restart",
    () =>
      Effect.gen(function* () {
        const url = yield* database;
        const params = { id: uuid() };
        const other = { id: uuid() };

        yield* Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* beforeReminders;
          yield* sql`INSERT INTO ${sql(displaysTable)} (id, version, launch, density, wall_idle_return)
          VALUES (${params.id}, 1, 'calendar', 'wall', 1)`;
        }).pipe(Effect.provide(clientLayer(url)));

        const { server, setTime } = testServer(url, summerMorning);

        const first = yield* Effect.gen(function* () {
          const api = yield* client;
          const http = yield* HttpClient.HttpClient;
          assert.equal(
            (yield* http.get(`/api/displays/${params.id}/reminders?timeZone=UTC`)).headers[
              "cache-control"
            ],
            "no-store",
          );
          assert.equal((yield* api.displays.get({ params })).launch, "calendar");
          assert.equal((yield* api.reminders.getSettings({ params })).enabled, false);
          yield* api.calendars.create({
            payload: { value: calendar({ id: "home" }), source: "local", ownerId: null },
          });
          const key = { calendarId: "home", uid: "swim" };

          yield* api.events.create({
            params: key,
            payload: {
              event: event({ ...key, start: utc("2026-06-01T09:14:00Z") }),
              overrides: [],
            },
          });

          const save = { params, payload: settings };
          assert.deepEqual(
            yield* api.reminders.updateSettings(save),
            yield* api.reminders.updateSettings(save),
          );
          assert.deepEqual(
            (yield* api.reminders.list({ params: other, query: utcZone })).items,
            [],
          );
          yield* api.reminders.updateSettings({ params: other, payload: settings });
          const list = api.reminders.list({ params, query: utcZone });
          const [item] = (yield* list).items;
          assert.isDefined(item);

          const action = {
            params: { ...params, reminderId: item.reminderId },
            query: utcZone,
            payload: { action: "snooze" as const, version: item.version, operationId: uuid() },
          };

          const [saved, duplicate] = yield* Effect.all(
            [api.reminders.act(action), api.reminders.act(action)],
            { concurrency: "unbounded" },
          );

          assert.deepEqual(saved, duplicate);
          assert.equal(saved.snoozedUntil, "2026-06-01T09:10:00.127Z");
          assert.deepEqual((yield* list).items, []);
          assert.lengthOf((yield* api.reminders.list({ params: other, query: utcZone })).items, 1);

          setTime("2026-06-01T09:10:00.126Z");
          assert.deepEqual((yield* list).items, []);
          setTime("2026-06-01T09:10:00.127Z");
          const [returned] = (yield* list).items;
          assert.isDefined(returned);
          assert.equal(returned.version, saved.version);

          const contenders = yield* Effect.forEach(
            ["snooze", "dismiss"] as const,
            (kind) =>
              api.reminders
                .act({
                  ...action,
                  payload: { action: kind, version: returned.version, operationId: uuid() },
                })
                .pipe(Effect.result),
            { concurrency: "unbounded" },
          );

          assert.lengthOf(contenders.filter(Result.isSuccess), 1);
          assert.instanceOf(contenders.find(Result.isFailure)?.failure, Conflict);

          return { action, saved };
        }).pipe(Effect.provide(server));

        yield* Effect.gen(function* () {
          const { reminders } = yield* client;
          assert.deepEqual((yield* reminders.list({ params, query: utcZone })).items, []);
          assert.deepEqual(yield* reminders.act(first.action), first.saved);
          assert.instanceOf(
            yield* reminders
              .act({
                ...first.action,
                payload: { ...first.action.payload, action: "dismiss" },
              })
              .pipe(Effect.flip),
            Conflict,
          );
        }).pipe(Effect.provide(testServer(url, "2026-06-01T10:00:00Z").server));
      }),
  );

  it.effect("separates same-title timed, overdue and undated chore reminders", () =>
    Effect.gen(function* () {
      const { server, setTime } = testServer(yield* database, "2026-11-02T01:15:00Z");
      yield* Effect.gen(function* () {
        const api = yield* client;
        const params = { id: uuid() };
        const query = { timeZone: "Asia/Tokyo" };
        yield* api.reminders.updateSettings({ params, payload: settings });

        for (const [id, schedule] of [
          ["early", OnceSchedule.make({ due: utc("2026-11-01T23:10:00Z") })],
          ["late", OnceSchedule.make({ due: utc("2026-11-02T00:05:00Z") })],
          ["overdue", OnceSchedule.make({ due: date("2026-11-01") })],
          ["anytime", OnceSchedule.make({})],
        ] as const) {
          yield* api.tasks.create({
            payload: {
              id,
              title: "Water herbs",
              schedule,
              partsOfDay: [],
              assignees: [],
              completion: "any",
              position: 0,
            },
          });
        }

        const list = api.reminders.list({ params, query });
        const { items } = yield* list;
        assert.deepEqual(
          items.map((entry) => entry.chore),
          [
            { day: "2026-11-01", partOfDay: null, dueAt: null },
            { day: "2026-11-02", partOfDay: null, dueAt: "2026-11-01T23:10:00Z" },
            { day: null, partOfDay: null, dueAt: null },
            { day: "2026-11-02", partOfDay: null, dueAt: "2026-11-02T00:05:00Z" },
          ],
        );
        const early = items[1];
        assert.isDefined(early);
        yield* api.reminders.act({
          params: { ...params, reminderId: early.reminderId },
          query,
          payload: { version: null, operationId: uuid(), action: "dismiss" },
        });
        assert.deepEqual(
          (yield* list).items,
          items.filter((entry) => entry !== early),
        );

        yield* api.tasks.create({
          payload: {
            id: "split",
            title: "Feed the cat",
            schedule: OnceSchedule.make({ due: utc("2026-11-01T23:10:00Z") }),
            partsOfDay: ["morning", "evening"],
            assignees: [],
            completion: "any",
            position: 0,
          },
        });
        setTime("2026-11-02T09:01:00Z");
        const split = (yield* list).items.filter(({ title }) => title === "Feed the cat");
        assert.deepEqual(
          split.map(({ dueAt, chore }) => [dueAt, chore?.partOfDay, chore?.dueAt]),
          [
            ["2026-11-02T00:00:00Z", "morning", "2026-11-01T23:10:00Z"],
            ["2026-11-02T09:00:00Z", "evening", "2026-11-01T23:10:00Z"],
          ],
        );
        assert.notEqual(split[0]?.reminderId, split[1]?.reminderId);
      }).pipe(Effect.provide(server));
    }),
  );

  it.effect(
    "uses the device clock across midnight and DST while projecting chores in the household zone",
    () =>
      Effect.gen(function* () {
        const { server, setTime } = testServer(yield* database, "2026-11-01T03:30:00Z");
        yield* Effect.gen(function* () {
          const api = yield* client;
          const params = { id: uuid() };
          const list = api.reminders.list({ params, query: displayZone });
          yield* api.householdTimeZone.update({ payload: { timeZone: "Asia/Tokyo", version: 0 } });
          yield* api.reminders.updateSettings({
            params,
            payload: { ...settings, quietHours: { start: "23:00", end: "01:30" } },
          });
          yield* api.tasks.create({
            payload: {
              id: "dishes",
              title: "Put dishes away",
              schedule: OnceSchedule.make({ due: date("2026-11-01") }),
              partsOfDay: [],
              assignees: [],
              completion: "any",
              position: 0,
            },
          });

          assert.deepEqual(yield* list, { items: [], timeZone: "Asia/Tokyo", quiet: true });
          setTime("2026-11-01T04:30:00Z");
          assert.isTrue((yield* list).quiet);
          setTime("2026-11-01T05:30:00Z");
          const [chore] = (yield* list).items;
          assert.isDefined(chore);
          assert.equal(chore.dueAt, "2026-11-01T00:00:00Z");
          assert.deepEqual(chore.chore, { day: "2026-11-01", partOfDay: null, dueAt: null });
          setTime("2026-11-01T06:15:00Z");
          assert.isTrue((yield* list).quiet);
          setTime("2026-11-01T06:30:00Z");

          const action = {
            params: { ...params, reminderId: chore.reminderId },
            query: displayZone,
            payload: { action: "snooze" as const, version: chore.version, operationId: uuid() },
          };

          yield* api.reminders.act(action);
          yield* api.tasks.complete({
            query: { timeZone: "Asia/Tokyo" },
            payload: {
              taskId: "dishes",
              partOfDay: null,
              occurrenceKey: "once",
              memberId: null,
              status: "done",
            },
          });

          setTime("2026-11-01T06:45:00Z");
          assert.deepEqual((yield* list).items, []);
          assert.instanceOf(
            yield* api.reminders
              .act({
                ...action,
                payload: { ...action.payload, operationId: uuid() },
              })
              .pipe(Effect.flip),
            Conflict,
          );
        }).pipe(Effect.provide(server));
      }),
  );

  it.effect(
    "uses travel from the previous day and invalidates only the retimed recurring occurrence",
    () =>
      Effect.gen(function* () {
        const { server, setTime } = testServer(yield* database, "2026-06-01T23:45:00Z");
        yield* Effect.gen(function* () {
          const { calendars, events, reminders } = yield* client;
          const params = { id: uuid() };
          const key = { calendarId: "home", uid: "swim" };
          const start = utc("2026-06-02T00:15:00Z");
          yield* calendars.create({
            payload: { value: calendar({ id: key.calendarId }), source: "local", ownerId: null },
          });

          const series = yield* events.create({
            params: key,
            payload: {
              event: event({ ...key, start, rrule: { freq: "DAILY", count: 3 } }),
              overrides: [],
            },
          });

          yield* events.setTravel({
            params: key,
            payload: { travelMinutes: 30, version: null, eventVersion: series.version },
          });
          yield* reminders.updateSettings({ params, payload: settings });

          const list = reminders.list({ params, query: utcZone });
          const [leave] = (yield* list).items;
          assert.isDefined(leave);
          assert.equal(leave.kind, "departure");
          assert.equal(leave.dueAt, "2026-06-01T23:45:00Z");
          assert.isNull(leave.chore);

          const action = {
            params: { ...params, reminderId: leave.reminderId },
            query: utcZone,
            payload: { action: "snooze" as const, version: leave.version, operationId: uuid() },
          };

          yield* reminders.act(action);

          const [renamed] = yield* events.edit({
            params: key,
            payload: {
              version: series.version,
              timeZone: "UTC",
              edit: { scope: "this", recurrenceId: start, patch: { title: "Swim lesson" } },
            },
          });

          assert.isDefined(renamed);
          assert.deepEqual((yield* list).items, []);

          const [moved] = yield* events.edit({
            params: key,
            payload: {
              version: renamed.version,
              timeZone: "UTC",
              edit: {
                scope: "this",
                recurrenceId: start,
                patch: { start: utc("2026-06-02T00:30:00Z") },
              },
            },
          });

          assert.isDefined(moved);
          assert.deepEqual((yield* list).items, []);

          setTime("2026-06-02T00:00:00Z");
          const [next] = (yield* list).items;
          assert.isDefined(next);
          assert.notEqual(next.reminderId, leave.reminderId);
          assert.instanceOf(
            yield* reminders
              .act({
                ...action,
                payload: { ...action.payload, operationId: uuid() },
              })
              .pipe(Effect.flip),
            Conflict,
          );
          yield* events.edit({
            params: key,
            payload: {
              version: moved.version,
              timeZone: "UTC",
              edit: { scope: "this", recurrenceId: start, patch: null },
            },
          });
          assert.deepEqual((yield* list).items, []);

          setTime("2026-06-02T23:50:00Z");
          assert.lengthOf((yield* list).items, 1);
        }).pipe(Effect.provide(server));
      }),
  );
});
