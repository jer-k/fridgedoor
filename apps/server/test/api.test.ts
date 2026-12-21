import { NodeSyncScheduler } from "../src/node/sync-driver.ts";
import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, layer } from "@effect/vitest";
import { parse } from "@fridgedoor/calendar/ics";
import { DateValue, type Event } from "@fridgedoor/calendar/model";
import { calendarTables } from "@fridgedoor/calendar/sql";
import { calendar, event, utc, zoned } from "@fridgedoor/calendar/testing";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import {
  allocateAppEventUid,
  CalendarFeedUnavailable,
  IcsUploadTooLarge,
  InvalidCalendarRequest,
  ReadOnlyCalendar,
  SubscriptionFeedError,
} from "@fridgedoor/domain/calendar";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import type { DatabaseDialect } from "@fridgedoor/domain/health";
import {
  AfterCompletionSchedule,
  InvalidTaskRequest,
  OnceSchedule,
  RepeatingSchedule,
  UnknownTaskMember,
  type TaskDetails,
} from "@fridgedoor/domain/tasks";
import { ConfigProvider, Deferred, Effect, Fiber, Layer, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient, Statement } from "effect/sql";
import { TestClock } from "effect/testing";
import { SyncScheduler } from "../src/feeds/sync-scheduler.ts";
import { apiLayer } from "../src/api.ts";
import { ownersTable, subscriptionsTable, taskCompletionsTable } from "../src/migrations/index.ts";
import { layerUrl } from "../src/node/database.ts";
import { IcsFeedPolicyLive } from "../src/node/ics-feed-network.ts";
import { PreparationLinksFollowReorders } from "../src/departure-preparation/store.ts";
import { TaskStore } from "../src/tasks/store.ts";
import { googleUrl, ics, icloudUrl, makeFakeFeed, vevent } from "./fake-ics-feed.ts";

const tablePrefix = "api_test_calendar_";

const uploadLimit = 1024;

const occurrenceRange = {
  from: "2026-01-01T00:00:00Z",
  to: "2026-01-03T00:00:00Z",
  timeZone: "UTC",
};

const utcZone = { timeZone: "UTC" };

const taskHistory = {
  from: "1969-01-01T00:00:00Z",
  to: "2100-01-01T00:00:00Z",
  timeZone: "UTC",
};

const taskDetails = (details: Partial<TaskDetails> = {}): TaskDetails => ({
  title: "Tidy up",
  assignees: [],
  partsOfDay: [],
  schedule: OnceSchedule.make({}),
  completion: "each",
  position: 0,
  ...details,
});

const TestServer = (
  url: string,
  statements: Array<ReturnType<Statement.Statement<unknown>["compile"]>>,
  feeds: Layer.Layer<HttpClient.HttpClient>,
  scheduler = NodeSyncScheduler,
) => {
  const collect: Statement.Transformer = (statement) =>
    Effect.sync(() => {
      statements.push(statement.compile());

      return statement;
    });

  return HttpRouter.serve(apiLayer(scheduler), {
    disableListenLog: true,
    disableLogger: true,
    middleware: Effect.provideService(Statement.CurrentTransformer, collect),
  }).pipe(
    Layer.provide(feeds),
    Layer.provide(IcsFeedPolicyLive),
    Layer.provide(
      ConfigProvider.layer(ConfigProvider.fromUnknown({ CALENDAR_ICS_MAX_BYTES: uploadLimit })),
    ),
    Layer.provideMerge(layerUrl(url, tablePrefix)),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );
};

const schedulingFeed = makeFakeFeed();

const rescheduled: Array<number | null> = [];

const schedulingDriver = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: (nextDue) =>
    Effect.tap(nextDue, (next) =>
      Effect.sync(() => {
        rescheduled.push(next);
      }),
    ),
});

layer(TestServer(":memory:", [], schedulingFeed.layer, schedulingDriver))((it) => {
  it.effect("reschedules after adding, changing and deleting a subscription", () =>
    Effect.gen(function* () {
      schedulingFeed.replies.set(googleUrl, { kind: "snapshot", body: ics(), etag: '"1"' });
      const client = yield* HttpApiClient.make(FridgedoorApi);
      const calendarId = SecureRandom.uuidV4Unsafe();

      const payload = {
        value: calendar({ id: calendarId }),
        source: "ics" as const,
        ownerId: null,
        url: googleUrl,
      };

      const created = yield* client.calendars.create({ payload });

      const updated = yield* client.calendars.update({
        params: { calendarId },
        payload: { ...payload, pollIntervalSeconds: 60, version: created.version },
      });

      yield* client.calendars.remove({
        params: { calendarId },
        query: { version: updated.version },
      });

      assert.deepEqual(rescheduled, [
        Date.parse(created.sync?.nextAttemptAt ?? ""),
        Date.parse(updated.sync?.nextAttemptAt ?? ""),
        null,
      ]);
    }),
  );
});

const pgUrl = process.env["TEST_DATABASE_URL"];

const databases: ReadonlyArray<{ dialect: DatabaseDialect; url: string }> = [
  { dialect: "sqlite", url: ":memory:" },
  ...(pgUrl === undefined ? [] : [{ dialect: "pg" as const, url: pgUrl }]),
];

describe.each(databases)("$dialect", ({ dialect, url }) => {
  const statements: Array<ReturnType<Statement.Statement<unknown>["compile"]>> = [];

  const fake = makeFakeFeed();

  const idleScheduler = SyncScheduler.layer({
    concurrency: 2,
    start: () => Effect.void,
    reschedule: () => Effect.void,
  });

  layer(TestServer(url, [], fake.layer, idleScheduler))((it) => {
    for (const edit of ["reassign", "change part", "edit definition"] as const) {
      it.effect(`keeps Tuesday current after finishing Monday’s cycle and applying ${edit}`, () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const monday = "1970-01-05";
          const tuesday = "1970-01-06";
          const wednesday = "1970-01-07";

          const ada = yield* client.members.create({
            payload: { id: SecureRandom.uuidV4Unsafe(), name: "Ada", colour: "blue" },
          });

          const sam = yield* client.members.create({
            payload: { id: SecureRandom.uuidV4Unsafe(), name: "Sam", colour: "green" },
          });

          const details = taskDetails({
            schedule: AfterCompletionSchedule.make({ start: monday, everyDays: 1 }),
            assignees: [ada.id],
            partsOfDay: ["morning"],
          });

          const { id, version } = yield* client.tasks.create({
            payload: { id: SecureRandom.uuidV4Unsafe(), ...details },
          });

          yield* TestClock.setTime(Date.parse(`${monday}T09:00:00Z`));
          yield* client.tasks.complete({
            query: utcZone,
            payload: {
              taskId: id,
              occurrenceKey: monday,
              partOfDay: "morning",
              memberId: ada.id,
              status: "done",
            },
          });

          yield* TestClock.setTime(Date.parse(`${tuesday}T09:00:00Z`));

          const query = { from: `${tuesday}T00:00:00Z`, to: `${wednesday}T00:00:00Z`, ...utcZone };

          const cycles = client.tasks
            .occurrences({ query })
            .pipe(Effect.map((items) => items.filter((item) => item.taskId === id)));

          assert.deepEqual(
            (yield* cycles).map((item) => item.occurrenceKey),
            [tuesday],
          );

          const move =
            edit === "change part"
              ? { partsOfDay: ["afternoon"] as const }
              : { assignees: [sam.id] };

          if (edit === "edit definition") {
            const sql = yield* SqlClient.SqlClient;
            yield* sql`UPDATE ${sql(taskCompletionsTable)} SET cycle_finished = 0 WHERE task_id = ${id}`;

            yield* client.tasks.update({
              params: { taskId: id },
              payload: { ...details, ...move, version },
            });
          } else {
            yield* client.tasks.reorder({ payload: [{ id, version, position: 0, ...move }] });
          }

          const items = yield* cycles;
          assert.deepEqual(
            items.map((item) => item.occurrenceKey),
            [tuesday],
          );
          const [item] = items;
          assert.isDefined(item);
          const partOfDay = edit === "change part" ? "afternoon" : "morning";
          const memberId = edit === "change part" ? ada.id : sam.id;

          assert.equal(item.partOfDay, partOfDay);
          assert.equal(item.slots[0]?.memberId, memberId);
          assert.isNull(item.slots[0]?.at);

          yield* client.tasks.complete({
            query: utcZone,
            payload: {
              taskId: id,
              occurrenceKey: item.occurrenceKey,
              partOfDay,
              memberId,
              status: "done",
            },
          });

          yield* client.tasks.undo({
            query: {
              taskId: id,
              occurrenceKey: item.occurrenceKey,
              partOfDay,
              memberId,
              ...utcZone,
            },
          });

          const restored = yield* cycles;
          const slotVersion = restored[0]?.slots[0]?.slotVersion;

          assert.isDefined(slotVersion);
          assert.notEqual(slotVersion, item.slots[0]?.slotVersion);
          assert.deepEqual(restored, [
            { ...item, slots: item.slots.map((slot) => ({ ...slot, slotVersion })) },
          ]);
        }),
      );
    }
  });

  layer(TestServer(url, statements, fake.layer))((it) => {
    it.effect("reports a healthy database", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const health = yield* client.system.health();
        assert.strictEqual(health.status, "ok");
        assert.strictEqual(health.database, dialect);
      }),
    );

    it.effect("rolls back task writes that encounter an unknown assignee", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        const member = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Task owner", colour: "blue" },
        });

        const taskId = SecureRandom.uuidV4Unsafe();
        const params = { taskId };
        const details = taskDetails({ assignees: [member.id] });
        const missing = SecureRandom.uuidV4Unsafe();
        const invalid = { ...details, title: "Rolled back", assignees: [member.id, missing] };
        const unknown = new UnknownTaskMember({ memberId: missing });

        assert.deepEqual(
          yield* Effect.flip(client.tasks.create({ payload: { id: taskId, ...invalid } })),
          unknown,
        );
        assert.deepEqual(
          yield* Effect.flip(client.tasks.get({ params })),
          new NotFound({ id: taskId }),
        );

        const created = yield* client.tasks.create({ payload: { id: taskId, ...details } });

        assert.deepEqual(
          yield* Effect.flip(
            client.tasks.update({ params, payload: { ...invalid, version: created.version } }),
          ),
          unknown,
        );
        assert.deepEqual(yield* client.tasks.get({ params }), created);

        yield* client.members.remove({
          params: { memberId: member.id },
          query: { version: member.version },
        });
        assert.deepEqual((yield* client.tasks.get({ params })).assignees, []);

        const updated = yield* client.tasks.update({
          params,
          payload: { ...taskDetails(), title: "Water plants", version: created.version },
        });

        assert.deepInclude(yield* client.tasks.list(), updated);
        assert.notEqual(updated.version, created.version);
        assert.deepEqual(
          yield* Effect.flip(
            client.tasks.update({ params, payload: { ...details, version: created.version } }),
          ),
          new Conflict({ id: taskId }),
        );
        assert.deepEqual(
          yield* Effect.flip(client.tasks.remove({ params, query: { version: created.version } })),
          new Conflict({ id: taskId }),
        );
        yield* client.tasks.remove({ params, query: { version: updated.version } });
        assert.deepEqual(
          yield* Effect.flip(client.tasks.remove({ params, query: { version: updated.version } })),
          new NotFound({ id: taskId }),
        );
        assert.deepEqual(
          yield* Effect.flip(
            client.tasks.update({ params, payload: { ...details, version: updated.version } }),
          ),
          new NotFound({ id: taskId }),
        );
      }),
    );

    it.effect(
      "saves a section move and global reorder together, preserves history, and rolls back conflicts",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const id = SecureRandom.uuidV4Unsafe();

          const member = yield* client.members.create({
            payload: { id, name: "Board member", colour: "blue" },
          });

          const firstId = `${id}-a`;
          const secondId = `${id}-b`;

          const first = yield* client.tasks.create({
            payload: { id: firstId, ...taskDetails({ assignees: [member.id] }) },
          });

          const second = yield* client.tasks.create({
            payload: { id: secondId, ...taskDetails({ position: 1 }) },
          });

          yield* client.tasks.complete({
            query: utcZone,
            payload: {
              taskId: firstId,
              occurrenceKey: "once",
              partOfDay: null,
              memberId: member.id,
              status: "done",
            },
          });

          const entries = [
            { id: firstId, version: first.version, position: 1, assignees: [] },
            { id: secondId, version: second.version, position: 0 },
          ];

          const stream = yield* client.changes.stream();

          const events = yield* stream.pipe(
            Stream.tap((event) =>
              event === "ready" ? client.tasks.reorder({ payload: entries }) : Effect.void,
            ),
            Stream.take(2),
            Stream.runCollect,
          );

          assert.deepEqual(events, ["ready", "changed"]);
          const getFirst = client.tasks.get({ params: { taskId: firstId } });
          const getSecond = client.tasks.get({ params: { taskId: secondId } });
          const moved = yield* getFirst;
          const reordered = yield* getSecond;
          assert.deepEqual(moved.assignees, []);
          assert.equal(moved.position, 1);
          assert.equal(reordered.position, 0);

          const stale = yield* Effect.flip(
            client.tasks.reorder({
              payload: [
                { id: firstId, version: moved.version, position: 0, assignees: [member.id] },
                { id: secondId, version: second.version, position: 1 },
              ],
            }),
          );

          assert.deepEqual(stale, new Conflict({ id: secondId }));
          assert.deepEqual(yield* getFirst, moved);
          assert.deepEqual(yield* getSecond, reordered);

          const missing = yield* Effect.flip(
            client.tasks.reorder({
              payload: [
                { id: firstId, version: moved.version, position: 0 },
                {
                  id: secondId,
                  version: reordered.version,
                  position: 1,
                  assignees: [`${id}-missing`],
                },
              ],
            }),
          );

          assert.deepEqual(missing, new UnknownTaskMember({ memberId: `${id}-missing` }));
          assert.deepEqual(yield* getFirst, moved);
          assert.deepEqual(yield* getSecond, reordered);

          yield* client.tasks.reorder({
            payload: [{ id: firstId, version: moved.version, position: 1, assignees: [member.id] }],
          });
          const items = yield* client.tasks.occurrences({ query: taskHistory });
          assert.equal(items.find(({ taskId }) => taskId === firstId)?.slots[0]?.status, "done");
        }),
    );

    it.effect("checks unchanged reorder positions and rolls back a stale placement", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const prefix = SecureRandom.uuidV4Unsafe();
        const ids = ["a", "b", "c"].map((suffix) => `${prefix}-${suffix}`);

        const [a, b, c] = yield* Effect.forEach(ids, (id) =>
          client.tasks.create({ payload: { id, ...taskDetails() } }),
        );

        assert.isDefined(a);
        assert.isDefined(b);
        assert.isDefined(c);

        const read = (taskId: string) => client.tasks.get({ params: { taskId } });
        const dragged = { id: c.id, version: c.version, position: 0 };
        yield* client.tasks.reorder({ payload: [dragged] });
        assert.deepEqual(yield* read(c.id), c);

        yield* client.tasks.reorder({ payload: [{ ...dragged, position: 10 }] });
        const moved = yield* read(c.id);

        const result = yield* Effect.flip(
          client.tasks.reorder({
            payload: [
              { id: a.id, version: a.version, position: 1 },
              { id: b.id, version: b.version, position: 2 },
              dragged,
            ],
          }),
        );

        assert.deepEqual(result, new Conflict({ id: c.id }));
        assert.deepEqual(yield* read(a.id), a);
        assert.deepEqual(yield* read(b.id), b);
        assert.deepEqual(yield* read(c.id), moved);
        assert.equal(moved.position, 10);
      }),
    );

    it.effect("completes, skips, retries and undoes tasks while filtering personal slots", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        const ada = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Ada", colour: "blue" },
        });

        const bea = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Bea", colour: "green" },
        });

        const assigned = yield* client.tasks.create({
          payload: {
            id: SecureRandom.uuidV4Unsafe(),
            ...taskDetails({ assignees: [bea.id, ada.id], partsOfDay: ["morning"] }),
          },
        });

        const shared = yield* client.tasks.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), ...taskDetails() },
        });

        const onlyBea = yield* client.tasks.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), ...taskDetails({ assignees: [bea.id] }) },
        });

        const query = { ...taskHistory, members: [ada.id] };

        const getSlots = client.tasks
          .occurrences({ query })
          .pipe(Effect.map((items) => items.find(({ taskId }) => taskId === assigned.id)?.slots));

        const initial = yield* client.tasks.occurrences({ query });
        assert.deepEqual(assigned.assignees, [bea.id, ada.id]);
        assert.isTrue(initial.some(({ taskId }) => taskId === shared.id));
        assert.isFalse(initial.some(({ taskId }) => taskId === onlyBea.id));
        assert.deepEqual(
          (yield* getSlots)?.map(({ memberId }) => memberId),
          [ada.id],
        );

        const target = {
          taskId: assigned.id,
          occurrenceKey: "once",
          partOfDay: "morning",
          memberId: ada.id,
        } as const;

        const payload = { ...target, status: "done" } as const;

        assert.deepEqual(yield* client.tasks.complete({ query: utcZone, payload }), payload);

        const done = yield* getSlots;
        assert.equal(done?.[0]?.status, "done");
        assert.equal(done?.[0]?.completedBy, ada.id);
        assert.isString(done?.[0]?.at);

        yield* client.tasks.complete({ query: utcZone, payload });
        assert.deepEqual(yield* getSlots, done);

        yield* client.tasks.complete({
          query: utcZone,
          payload: { ...payload, status: "skipped" },
        });
        assert.equal((yield* getSlots)?.[0]?.status, "skipped");

        for (const invalid of [
          { occurrenceKey: "unknown" },
          { partOfDay: "evening" },
          { memberId: null },
        ] as const) {
          const error = yield* Effect.flip(
            client.tasks.complete({ query: utcZone, payload: { ...payload, ...invalid } }),
          );

          assert.instanceOf(error, InvalidTaskRequest);
        }

        yield* client.tasks.undo({ query: { ...target, ...utcZone } });
        yield* client.tasks.undo({ query: { ...target, ...utcZone } });
        assert.isNull((yield* getSlots)?.[0]?.completedBy);

        const sharedTarget = { taskId: shared.id, occurrenceKey: "once", partOfDay: null };
        yield* client.tasks.complete({
          query: utcZone,
          payload: { ...sharedTarget, memberId: bea.id, status: "done" },
        });
        const completed = yield* client.tasks.occurrences({ query });
        const sharedSlot = completed.find(({ taskId }) => taskId === shared.id)?.slots[0];
        assert.equal(sharedSlot?.status, "done");
        assert.equal(sharedSlot?.completedBy, bea.id);
        assert.isNull(sharedSlot?.memberId);

        yield* client.tasks.undo({
          query: { taskId: shared.id, occurrenceKey: "once", ...utcZone },
        });
        const undone = yield* client.tasks.occurrences({ query });
        assert.equal(
          undone.find(({ taskId }) => taskId === shared.id)?.slots[0]?.status,
          "pending",
        );
      }),
    );

    it.effect("completes and undoes only the selected personal routine slot over HTTP", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        const ada = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Ada", colour: "#367951" },
        });

        const max = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Max", colour: "#6961bd" },
        });

        const task = yield* client.tasks.create({
          payload: {
            id: SecureRandom.uuidV4Unsafe(),
            ...taskDetails({ assignees: [ada.id, max.id], partsOfDay: ["morning", "evening"] }),
          },
        });

        const timeZone = "America/Los_Angeles";

        const query = {
          from: "1969-12-31T08:00:00Z",
          to: "1970-01-01T08:00:00Z",
          timeZone,
        };

        const readSlots = (memberId: string) =>
          client.tasks.occurrences({ query: { ...query, members: [memberId] } }).pipe(
            Effect.map((items) =>
              items
                .filter(({ taskId }) => taskId === task.id)
                .map(({ day, partOfDay, slots }) => ({
                  day,
                  partOfDay,
                  slots,
                })),
            ),
          );

        const maxBefore = yield* readSlots(max.id);
        const adaBefore = yield* readSlots(ada.id);

        const target = {
          taskId: task.id,
          occurrenceKey: "once",
          partOfDay: "morning",
          memberId: ada.id,
        } as const;

        const writeQuery = { timeZone, expectedPersonalSlot: ada.id };
        const wrongMember = { timeZone, expectedPersonalSlot: max.id };
        const payload = { ...target, status: "done" } as const;

        assert.deepEqual(
          adaBefore.map(({ day, partOfDay, slots }) => [day, partOfDay, slots[0]?.memberId]),
          [
            ["1969-12-31", "morning", ada.id],
            ["1969-12-31", "evening", ada.id],
          ],
        );
        assert.instanceOf(
          yield* Effect.flip(client.tasks.complete({ query: wrongMember, payload })),
          Conflict,
        );
        assert.deepEqual(yield* readSlots(ada.id), adaBefore);
        yield* client.tasks.complete({ query: writeQuery, payload });

        const [morning, evening] = yield* readSlots(ada.id);

        assert.equal(morning?.slots[0]?.completedBy, ada.id);
        assert.equal(morning?.slots[0]?.status, "done");
        assert.deepEqual(evening, adaBefore[1]);
        assert.deepEqual(yield* readSlots(max.id), maxBefore);

        assert.instanceOf(
          yield* Effect.flip(client.tasks.undo({ query: { ...target, ...wrongMember } })),
          Conflict,
        );
        assert.deepEqual((yield* readSlots(ada.id))[0], morning);
        yield* client.tasks.undo({ query: { ...target, ...writeQuery } });

        const restored = yield* readSlots(ada.id);
        const slotVersion = restored[0]?.slots[0]?.slotVersion;

        assert.isDefined(slotVersion);
        assert.notEqual(slotVersion, adaBefore[0]?.slots[0]?.slotVersion);
        assert.notEqual(slotVersion, morning?.slots[0]?.slotVersion);
        assert.deepEqual(
          restored,
          adaBefore.map((item) =>
            item.partOfDay === "morning"
              ? { ...item, slots: item.slots.map((slot) => ({ ...slot, slotVersion })) }
              : item,
          ),
        );
        assert.deepEqual(yield* readSlots(max.id), maxBefore);
      }),
    );

    it.effect("rejects stale personal completion and undo after the task becomes shared", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        const ada = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Ada", colour: "#367951" },
        });

        const max = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Max", colour: "#6961bd" },
        });

        const details = taskDetails({ assignees: [ada.id, max.id] });

        const { id, version } = yield* client.tasks.create({
          payload: { ...details, id: SecureRandom.uuidV4Unsafe() },
        });

        const readSlots = client.tasks
          .occurrences({ query: taskHistory })
          .pipe(Effect.map((items) => items.find(({ taskId }) => taskId === id)?.slots));

        const target = { taskId: id, occurrenceKey: "once", memberId: ada.id } as const;
        const personalQuery = { ...utcZone, expectedPersonalSlot: ada.id };

        assert.deepEqual(
          (yield* readSlots)?.map(({ memberId }) => memberId),
          [ada.id, max.id],
        );
        yield* client.tasks.update({
          params: { taskId: id },
          payload: { ...details, completion: "any", version },
        });
        yield* client.tasks.complete({
          query: utcZone,
          payload: { ...target, partOfDay: null, memberId: max.id, status: "skipped" },
        });

        const shared = yield* readSlots;

        assert.deepInclude(shared?.[0], { memberId: null, status: "skipped", completedBy: max.id });
        assert.instanceOf(
          yield* Effect.flip(
            client.tasks.complete({
              query: personalQuery,
              payload: { ...target, partOfDay: null, status: "done" },
            }),
          ),
          Conflict,
        );
        assert.deepEqual(yield* readSlots, shared);
        assert.instanceOf(
          yield* Effect.flip(client.tasks.undo({ query: { ...target, ...personalQuery } })),
          Conflict,
        );
        assert.deepEqual(yield* readSlots, shared);

        yield* client.tasks.undo({ query: { ...target, ...utcZone } });
        assert.deepInclude((yield* readSlots)?.[0], {
          memberId: null,
          status: "pending",
          completedBy: null,
        });
      }),
    );

    it.effect("reads a member's ordered routine with current, next and progress over HTTP", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);

        const ada = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Ada", colour: "#367951" },
        });

        const max = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Max", colour: "#6961bd" },
        });

        const create = (title: string, details: Partial<TaskDetails> = {}) =>
          client.tasks.create({
            payload: {
              id: SecureRandom.uuidV4Unsafe(),
              ...taskDetails({ title, assignees: [ada.id, max.id], ...details }),
            },
          });

        const first = yield* create("Get dressed", {
          position: 10,
          partsOfDay: ["morning"],
          schedule: OnceSchedule.make({ due: utc("1969-12-31T19:00:00Z") }),
        });

        const second = yield* create("Brush teeth", {
          position: 20,
          partsOfDay: ["morning"],
          schedule: OnceSchedule.make({ due: utc("1969-12-31T18:00:00Z") }),
        });

        const evening = yield* create("Pack school bag", { position: 0, partsOfDay: ["evening"] });
        const anytime = yield* create("Water the plant", { position: -1 });

        yield* create("Shared", { completion: "any", partsOfDay: ["morning"] });
        yield* create("Unassigned", { assignees: [] });
        yield* create("Max only", { assignees: [max.id] });
        yield* create("Yesterday's task", {
          schedule: OnceSchedule.make({ due: DateValue.make({ value: "1969-12-30" }) }),
        });

        const day = "1969-12-31";
        const timeZone = "America/Los_Angeles";
        const query = { memberId: ada.id, day, timeZone };
        const read = client.tasks.routine({ query });

        const initial = yield* read;

        assert.deepInclude(initial, query);
        assert.deepEqual(
          initial.steps.map(({ occurrence }) => occurrence.taskId),
          [first.id, second.id, evening.id, anytime.id],
        );
        assert.isTrue(initial.steps.every(({ slot }) => slot.memberId === ada.id));
        assert.equal(initial.current?.occurrence.taskId, first.id);
        assert.equal(initial.next?.occurrence.taskId, second.id);
        assert.deepEqual(initial.progress, { finished: 0, total: 4 });

        for (const [task, status] of [
          [first, "done"],
          [second, "skipped"],
        ] as const) {
          yield* client.tasks.complete({
            query: { timeZone, expectedPersonalSlot: ada.id },
            payload: {
              taskId: task.id,
              occurrenceKey: "once",
              partOfDay: "morning",
              memberId: ada.id,
              status,
            },
          });
        }

        const progressed = yield* read;

        assert.equal(progressed.current?.occurrence.taskId, evening.id);
        assert.equal(progressed.next?.occurrence.taskId, anytime.id);
        assert.deepEqual(progressed.progress, { finished: 2, total: 4 });
        assert.deepEqual(
          progressed.steps.slice(0, 2).map(({ slot }) => slot.status),
          ["done", "skipped"],
        );
        assert.equal(
          (yield* client.tasks.routine({ query: { ...query, memberId: max.id } })).progress
            .finished,
          0,
        );
        assert.instanceOf(
          yield* Effect.flip(
            client.tasks.routine({ query: { ...query, memberId: "missing-member" } }),
          ),
          NotFound,
        );
      }),
    );

    it.effect(
      "reads a plain routine date using the caller's zone across a daylight saving boundary",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);

          const member = yield* client.members.create({
            payload: { id: SecureRandom.uuidV4Unsafe(), name: "Ada", colour: "#367951" },
          });

          const create = (due: string) =>
            client.tasks.create({
              payload: {
                id: SecureRandom.uuidV4Unsafe(),
                ...taskDetails({
                  assignees: [member.id],
                  schedule: OnceSchedule.make({ due: utc(due) }),
                }),
              },
            });

          const first = yield* create("2026-11-01T07:00:00Z");
          const last = yield* create("2026-11-02T07:59:59Z");

          yield* create("2026-11-01T06:59:59Z");
          yield* create("2026-11-02T08:00:00Z");

          const query = { memberId: member.id, day: "2026-11-01", timeZone: "America/Los_Angeles" };
          const local = yield* client.tasks.routine({ query });

          assert.sameMembers(
            local.steps.map(({ occurrence }) => occurrence.taskId),
            [first.id, last.id],
          );
          assert.isTrue(local.steps.every(({ occurrence }) => occurrence.day === query.day));

          const utcRoutine = yield* client.tasks.routine({ query: { ...query, timeZone: "UTC" } });

          assert.isFalse(utcRoutine.steps.some(({ occurrence }) => occurrence.taskId === last.id));
          const http = yield* HttpClient.HttpClient;

          const badDate = HttpClientRequest.get("/api/task-routine").pipe(
            HttpClientRequest.setUrlParams({ ...query, day: "2026-02-30" }),
          );

          assert.equal((yield* http.execute(badDate)).status, 400);
        }),
    );

    it.effect("validates task occurrence bounds and matches the 200th member", () =>
      Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient;
        const client = yield* HttpApiClient.make(FridgedoorApi);

        const ada = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Ada", colour: "blue" },
        });

        const bea = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Bea", colour: "green" },
        });

        const create = (details: Partial<TaskDetails>) =>
          client.tasks.create({
            payload: { id: SecureRandom.uuidV4Unsafe(), ...taskDetails(details) },
          });

        const personal = yield* create({ assignees: [bea.id, ada.id] });
        const shared = yield* create({ assignees: [bea.id, ada.id], completion: "any" });
        const unassigned = yield* create({});
        const onlyBea = yield* create({ assignees: [bea.id] });

        const members = [...Array.from({ length: 199 }, (_, index) => `member-${index}`), ada.id];

        const filtered = yield* client.tasks.occurrences({
          query: { ...occurrenceRange, members },
        });

        assert.deepEqual(
          filtered
            .find(({ taskId }) => taskId === personal.id)
            ?.slots.map(({ memberId }) => memberId),
          [ada.id],
        );
        assert.isNull(filtered.find(({ taskId }) => taskId === shared.id)?.slots[0]?.memberId);
        assert.isNull(filtered.find(({ taskId }) => taskId === unassigned.id)?.slots[0]?.memberId);
        assert.isFalse(filtered.some(({ taskId }) => taskId === onlyBea.id));

        const all = yield* client.tasks.occurrences({ query: occurrenceRange });
        assert.deepEqual(
          all.find(({ taskId }) => taskId === personal.id)?.slots.map(({ memberId }) => memberId),
          [bea.id, ada.id],
        );
        assert.isTrue(all.some(({ taskId }) => taskId === onlyBea.id));

        const empty = yield* TaskStore.use((store) =>
          store.occurrences({ ...occurrenceRange, members: [] }),
        ).pipe(Effect.provide(TaskStore.layer.pipe(Layer.provide(PreparationLinksFollowReorders))));

        assert.isTrue(empty.some(({ taskId }) => taskId === unassigned.id));
        const assigned = [personal.id, shared.id, onlyBea.id];
        assert.isFalse(empty.some(({ taskId }) => assigned.includes(taskId)));

        const over = HttpClientRequest.get("/api/task-occurrences", {
          urlParams: { ...occurrenceRange, members: ["overflow", ...members] },
        });

        assert.equal((yield* http.execute(over)).status, 400);

        const reversed = { ...occurrenceRange, from: occurrenceRange.to, to: occurrenceRange.from };
        const badRange = yield* Effect.flip(client.tasks.occurrences({ query: reversed }));
        assert.instanceOf(badRange, InvalidTaskRequest);
      }),
    );

    it.effect("reads 120 days of daily task occurrences with a completion after the range", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const start = "1969-01-01";
        const lastKey = "date:1969-04-30";
        const query = { from: `${start}T00:00:00Z`, to: "1969-05-01T00:00:00Z", ...utcZone };

        const { id } = yield* client.tasks.create({
          payload: {
            id: SecureRandom.uuidV4Unsafe(),
            ...taskDetails({
              schedule: RepeatingSchedule.make({
                start: DateValue.make({ value: start }),
                rrule: { freq: "DAILY", count: 120 },
              }),
            }),
          },
        });

        yield* client.tasks.complete({
          query: utcZone,
          payload: { taskId: id, occurrenceKey: lastKey, partOfDay: null, status: "done" },
        });

        const occurrences = (yield* client.tasks.occurrences({ query })).filter(
          ({ taskId }) => taskId === id,
        );

        assert.lengthOf(occurrences, 120);
        assert.equal(occurrences[0]?.occurrenceKey, `date:${start}`);
        const last = occurrences.at(-1);
        assert.equal(last?.occurrenceKey, lastKey);
        assert.equal(last?.slots[0]?.status, "done");
        assert.isAtLeast(Date.parse(last?.slots[0]?.at ?? ""), Date.parse(query.to));
      }),
    );

    it.effect("requires a valid time zone on both completion endpoints", () =>
      Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient;
        const target = { taskId: "unknown-task", occurrenceKey: "once" };

        const put = HttpClientRequest.put("/api/task-completions").pipe(
          HttpClientRequest.bodyJsonUnsafe({ ...target, partOfDay: null, status: "done" }),
        );

        const undo = HttpClientRequest.delete("/api/task-completions").pipe(
          HttpClientRequest.setUrlParams(target),
        );

        for (const request of [put, undo]) {
          assert.equal((yield* http.execute(request)).status, 400);
          const invalid = HttpClientRequest.setUrlParam(request, "timeZone", "Not/AZone");
          assert.equal((yield* http.execute(invalid)).status, 400);
          const valid = HttpClientRequest.setUrlParam(request, "timeZone", "America/Los_Angeles");
          assert.equal((yield* http.execute(valid)).status, 404);
        }
      }),
    );

    it.effect("reads only relevant completion rows from task history", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const sql = yield* SqlClient.SqlClient;
        const old = "2026-01-01";
        const today = "2026-01-02";
        const latest = "2026-01-03";
        const tomorrow = "2026-01-04";

        const schedules = [
          {
            schedule: OnceSchedule.make({}),
            rows: [
              [old, today],
              ["once", today],
            ],
            expected: ["once"],
          },
          {
            schedule: RepeatingSchedule.make({
              start: DateValue.make({ value: old }),
              rrule: { freq: "DAILY", count: 3 },
            }),
            rows: [
              [`date:${old}`, today],
              [`date:${today}`, old],
              [`date:${latest}`, today],
            ],
            expected: [`date:${today}`],
          },
          {
            schedule: AfterCompletionSchedule.make({ start: old, everyDays: 2 }),
            rows: [
              [old, old],
              [today, today],
              [latest, tomorrow],
            ],
            expected: [today, latest],
          },
        ];

        const query = { from: `${today}T00:00:00Z`, to: `${latest}T00:00:00Z`, ...utcZone };
        const completions = sql(taskCompletionsTable);

        for (const { schedule, rows, expected } of schedules) {
          const { id } = yield* client.tasks.create({
            payload: { id: SecureRandom.uuidV4Unsafe(), ...taskDetails({ schedule }) },
          });

          for (const [key, day] of rows) {
            const at = `${day}T00:00:00Z`;
            const atMs = Temporal.Instant.from(at).epochMilliseconds;
            yield* sql`
              INSERT INTO ${completions} (task_id, occurrence_key, part_of_day, slot, status, at, at_ms, local_day)
              VALUES (${id}, ${key}, '', '', 'done', ${at}, ${atMs}, ${day})
            `;
          }

          statements.length = 0;
          const items = yield* client.tasks.occurrences({ query });
          assert.equal(items.find((item) => item.taskId === id)?.slots[0]?.status, "done");

          const selects = statements.filter(
            ([statement, params]) =>
              statement.includes(taskCompletionsTable) && params.includes(id),
          );

          assert.lengthOf(selects, 1);
          const [select] = selects;
          assert.isDefined(select);
          const [statement, params] = select;
          const read = yield* sql.unsafe<{ occurrence_key: string }>(statement, params);
          assert.deepEqual(read.map((row) => row.occurrence_key).sort(), expected);
        }
      }),
    );

    it.effect("validates repeating completion keys and restores an after-completion cycle", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const date = "2026-01-02";

        const repeating = yield* client.tasks.create({
          payload: {
            id: SecureRandom.uuidV4Unsafe(),
            ...taskDetails({
              schedule: RepeatingSchedule.make({
                start: DateValue.make({ value: date }),
                rrule: { freq: "DAILY", count: 1 },
              }),
            }),
          },
        });

        const completion = {
          taskId: repeating.id,
          occurrenceKey: `date:${date}`,
          partOfDay: null,
          status: "done",
        } as const;

        yield* client.tasks.complete({ query: utcZone, payload: completion });
        const read = yield* client.tasks.occurrences({ query: occurrenceRange });
        assert.equal(read.find(({ taskId }) => taskId === repeating.id)?.slots[0]?.status, "done");

        const invalid = yield* Effect.flip(
          client.tasks.complete({
            query: utcZone,
            payload: { ...completion, occurrenceKey: "date:2026-01-03" },
          }),
        );

        assert.instanceOf(invalid, InvalidTaskRequest);

        const relative = yield* client.tasks.create({
          payload: {
            id: SecureRandom.uuidV4Unsafe(),
            ...taskDetails({
              schedule: AfterCompletionSchedule.make({ start: date, everyDays: 2 }),
            }),
          },
        });

        const payload = { ...completion, taskId: relative.id, occurrenceKey: date };

        const cycles = client.tasks
          .occurrences({ query: taskHistory })
          .pipe(Effect.map((items) => items.filter(({ taskId }) => taskId === relative.id)));

        yield* client.tasks.complete({ query: utcZone, payload });
        yield* client.tasks.complete({ query: utcZone, payload });
        const completed = yield* cycles;

        assert.lengthOf(completed, 2);
        assert.equal(
          completed.find(({ occurrenceKey }) => occurrenceKey === date)?.slots[0]?.status,
          "done",
        );

        yield* client.tasks.undo({
          query: { taskId: relative.id, occurrenceKey: date, ...utcZone },
        });
        const restored = yield* cycles;
        assert.deepEqual(
          restored.map(({ occurrenceKey }) => occurrenceKey),
          [date],
        );
        assert.isNull(restored[0]?.slots[0]?.at);
      }),
    );

    it.effect("shares after-completion keys across time zones and protects earlier cycles", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const firstDay = "1969-12-31";
        const secondDay = "1970-01-01";
        const firstAt = "1970-01-01T00:00:00Z";
        const losAngeles = { timeZone: "America/Los_Angeles" };

        const { id: taskId } = yield* client.tasks.create({
          payload: {
            id: SecureRandom.uuidV4Unsafe(),
            ...taskDetails({
              schedule: AfterCompletionSchedule.make({ start: firstDay, everyDays: 1 }),
            }),
          },
        });

        const first = { taskId, occurrenceKey: firstDay, partOfDay: null, status: "done" } as const;
        const second = { ...first, occurrenceKey: secondDay };

        const cycles = (timeZone: string) =>
          client.tasks
            .occurrences({ query: { ...taskHistory, timeZone } })
            .pipe(Effect.map((items) => items.filter((item) => item.taskId === taskId)));

        yield* client.tasks.complete({ query: losAngeles, payload: first });

        for (const { timeZone } of [losAngeles, utcZone]) {
          assert.deepEqual(
            (yield* cycles(timeZone)).map(({ occurrenceKey, slots }) => [
              occurrenceKey,
              slots[0]?.at,
            ]),
            [
              [firstDay, firstAt],
              [secondDay, null],
            ],
          );
        }

        yield* client.tasks.complete({ query: utcZone, payload: second });
        const afterCompletion = yield* cycles("UTC");
        assert.deepEqual(
          afterCompletion.map(({ occurrenceKey, slots }) => [occurrenceKey, slots[0]?.at]),
          [
            [firstDay, firstAt],
            [secondDay, firstAt],
            ["1970-01-02", null],
          ],
        );

        assert.deepEqual(
          yield* Effect.flip(
            client.tasks.undo({ query: { taskId, occurrenceKey: firstDay, ...utcZone } }),
          ),
          new Conflict({ id: taskId }),
        );
        assert.deepEqual(yield* cycles("UTC"), afterCompletion);

        yield* client.tasks.undo({ query: { taskId, occurrenceKey: secondDay, ...utcZone } });
        assert.deepEqual(
          (yield* cycles("UTC")).map(({ occurrenceKey, slots }) => [occurrenceKey, slots[0]?.at]),
          [
            [firstDay, firstAt],
            [secondDay, null],
          ],
        );
      }),
    );

    it.effect("seeds editable task board presets and version-checks saved views", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const views = yield* client.taskViews.list();
        const byPerson = views.find(({ id }) => id === "by-person");
        const byTime = views.find(({ id }) => id === "by-time-of-day");
        assert.isDefined(byPerson);
        assert.equal(byPerson.groupBy, "member");
        assert.equal(byPerson.layout, "columns");
        assert.isFalse(byPerson.settled);
        assert.equal(byTime?.groupBy, "partOfDay");
        assert.equal(byTime?.layout, "list");
        assert.isFalse(byTime?.settled);

        const viewId = SecureRandom.uuidV4Unsafe();
        const params = { viewId };

        const { settled: _, ...legacy } = byPerson;

        const response = yield* HttpClient.execute(
          HttpClientRequest.post("/api/task-views").pipe(
            HttpClientRequest.bodyJsonUnsafe({ ...legacy, id: viewId, name: "Week" }),
          ),
        );

        assert.equal(response.status, 201);
        const created = (yield* client.taskViews.list()).find(({ id }) => id === viewId);
        assert.isDefined(created);
        assert.isFalse(created.settled);

        const updated = yield* client.taskViews.update({
          params,
          payload: { ...created, settled: true, range: "week" },
        });

        const stale = { version: created.version };

        assert.isTrue(updated.settled);
        assert.deepInclude(yield* client.taskViews.list(), updated);
        assert.notEqual(updated.version, created.version);
        assert.deepEqual(
          yield* Effect.flip(client.taskViews.update({ params, payload: created })),
          new Conflict({ id: viewId }),
        );
        assert.deepEqual(
          yield* Effect.flip(client.taskViews.remove({ params, query: stale })),
          new Conflict({ id: viewId }),
        );

        yield* client.taskViews.remove({ params, query: { version: updated.version } });
        assert.deepEqual(
          yield* Effect.flip(
            client.taskViews.remove({ params, query: { version: updated.version } }),
          ),
          new NotFound({ id: viewId }),
        );
      }),
    );

    it.effect("publishes committed task writes on the shared change stream", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const payload = { id: SecureRandom.uuidV4Unsafe(), ...taskDetails() };
        const stream = yield* client.changes.stream();

        const changes = yield* stream.pipe(
          Stream.tap((change) =>
            change === "ready" ? client.tasks.create({ payload }) : Effect.void,
          ),
          Stream.take(2),
          Stream.runCollect,
        );

        assert.deepEqual(changes, ["ready", "changed"]);
        assert.deepInclude(yield* client.tasks.get({ params: { taskId: payload.id } }), payload);
      }),
    );

    it.effect("publishes member creates, updates and removals on the shared change stream", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const memberId = SecureRandom.uuidV4Unsafe();
        const params = { memberId };

        const expectChange = <A, E>(write: Effect.Effect<A, E>) =>
          Effect.gen(function* () {
            const events = yield* client.changes.stream();

            const received = yield* events.pipe(
              Stream.tap((event) => (event === "ready" ? write : Effect.void)),
              Stream.take(2),
              Stream.runCollect,
            );

            assert.deepEqual(received, ["ready", "changed"]);
          });

        yield* expectChange(
          client.members.create({ payload: { id: memberId, name: "Ada", colour: "green" } }),
        );
        const member = yield* client.members.get({ params });
        yield* expectChange(
          client.members.update({ params, payload: { ...member, name: "Adeline" } }),
        );
        const updated = yield* client.members.get({ params });
        assert.equal(updated.name, "Adeline");
        yield* expectChange(client.members.remove({ params, query: { version: updated.version } }));
        assert.instanceOf(yield* client.members.get({ params }).pipe(Effect.flip), NotFound);
      }),
    );

    it.effect("creates, updates, reads and deletes members and owned calendars", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const memberId = SecureRandom.uuidV4Unsafe();
        const calendarId = SecureRandom.uuidV4Unsafe();

        const member = yield* client.members.create({
          payload: {
            id: memberId,
            name: "Ada",
            colour: "#112233",
          },
        });

        const memberParams = { memberId };
        const params = { calendarId };

        const updated = yield* client.members.update({
          params: memberParams,
          payload: { ...member, name: "Ada L." },
        });

        assert.deepEqual(yield* client.members.get({ params: memberParams }), updated);
        assert.deepInclude(yield* client.members.list(), updated);

        const unknownOwner = yield* client.calendars
          .create({
            payload: { value: calendar({ id: calendarId }), ownerId: "missing", source: "local" },
          })
          .pipe(Effect.flip);

        assert.instanceOf(unknownOwner, NotFound);

        const created = yield* client.calendars.create({
          payload: { value: calendar({ id: calendarId }), ownerId: member.id, source: "local" },
        });

        const changed = yield* client.calendars.update({
          params,
          payload: { ...created, value: { ...created.value, name: "Shared" } },
        });

        assert.deepEqual(yield* client.calendars.get({ params }), changed);
        assert.deepInclude(yield* client.calendars.list(), changed);

        const protectedMember = yield* client.members.remove({
          params: memberParams,
          query: { version: updated.version },
          responseMode: "response-only",
        });

        assert.strictEqual(protectedMember.status, 409);
        assert.strictEqual(
          (yield* client.calendars.remove({
            params,
            query: { version: changed.version },
            responseMode: "response-only",
          })).status,
          204,
        );
        yield* client.members.remove({ params: memberParams, query: { version: updated.version } });
        assert.instanceOf(
          yield* client.members.get({ params: memberParams }).pipe(Effect.flip),
          NotFound,
        );
      }),
    );

    it.effect("creates, refreshes, reconfigures and removes a read-only ICS subscription", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const sql = yield* SqlClient.SqlClient;
        const calendarId = SecureRandom.uuidV4Unsafe();
        const params = { calendarId };

        const payload = {
          value: calendar({ id: calendarId, name: "Household plans", colour: "#112233" }),
          source: "ics" as const,
          ownerId: null,
          url: googleUrl,
        };

        fake.replies.set(googleUrl, { kind: "status", status: 404 });

        const rejected = yield* client.calendars.create({ payload }).pipe(Effect.flip);
        assert.instanceOf(rejected, SubscriptionFeedError);
        assert.equal(rejected.message, "Feed returned HTTP 404");
        assert.instanceOf(yield* client.calendars.get({ params }).pipe(Effect.flip), NotFound);

        fake.replies.set(googleUrl, {
          kind: "snapshot",
          body: ics(vevent("meeting", "Original")),
          etag: '"1"',
        });

        const created = yield* client.calendars.create({ payload });

        assert.equal(created.value.name, payload.value.name);
        assert.equal(created.value.colour, payload.value.colour);
        assert.notProperty(created, "url");
        assert.equal(created.sync?.pollIntervalSeconds, 900);
        assert.isString(created.sync?.lastSyncAt);
        assert.isString(created.sync?.nextAttemptAt);
        assert.deepEqual(yield* client.calendars.get({ params }), created);
        assert.deepInclude(yield* client.calendars.list(), created);

        const eventParams = { calendarId, uid: "meeting" };
        const entry = yield* client.events.get({ params: eventParams });

        const forbidden = yield* Effect.all([
          client.events
            .create({ params, payload: { event: event({ calendarId }), overrides: [] } })
            .pipe(Effect.flip),
          client.events.update({ params: eventParams, payload: entry }).pipe(Effect.flip),
          client.events
            .remove({ params: eventParams, query: { version: entry.version } })
            .pipe(Effect.flip),
          client.events
            .removeLocal({
              params: eventParams,
              payload: { scope: "one-off", version: entry.version },
            })
            .pipe(Effect.flip),
          client.events
            .edit({
              params: eventParams,
              payload: {
                version: entry.version,
                timeZone: "UTC",
                edit: { scope: "all", patch: { title: "Edit" } },
              },
            })
            .pipe(Effect.flip),
          client.calendars
            .importIcs({ params, query: { version: created.version }, payload: ics() })
            .pipe(Effect.flip),
        ]);

        for (const failure of forbidden) {
          assert.instanceOf(failure, ReadOnlyCalendar);
          assert.deepEqual(failure, new ReadOnlyCalendar({ id: calendarId }));
        }

        fake.replies.set(googleUrl, {
          kind: "snapshot",
          body: ics(vevent("meeting", "Refreshed")),
          etag: '"2"',
        });

        const refreshed = yield* client.calendars.refresh({ params });

        assert.notEqual(refreshed.version, created.version);
        assert.equal(
          (yield* client.events.get({ params: eventParams })).value.event.title,
          "Refreshed",
        );
        assert.equal(fake.requests.at(-1)?.etag, '"1"');

        const apple = icloudUrl.replace("webcal://", "https://");
        fake.replies.set(apple, {
          kind: "snapshot",
          body: ics(vevent("new", "From iCloud")),
          etag: '"2"',
        });

        const updated = yield* client.calendars.update({
          params,
          payload: { ...refreshed, url: icloudUrl, pollIntervalSeconds: 120, enabled: false },
        });

        assert.equal(fake.requests.at(-1)?.url, apple);
        assert.isUndefined(fake.requests.at(-1)?.etag);
        assert.equal(updated.sync?.pollIntervalSeconds, 120);
        assert.isFalse(updated.sync?.enabled);
        assert.isNull(updated.sync?.nextAttemptAt);
        assert.deepEqual(
          (yield* client.events.list({ params })).map(({ value }) => value.event.uid),
          ["new"],
        );
        assert.equal((yield* client.calendars.refresh({ params })).version, updated.version);

        yield* client.calendars.remove({ params, query: { version: updated.version } });

        const rows = yield* sql`SELECT calendar_id FROM ${sql(subscriptionsTable)}
          WHERE namespace = ${tablePrefix} AND calendar_id = ${calendarId}`;

        assert.lengthOf(rows, 0);
      }),
    );

    it.effect("recovers an ICS feed through HTTP without losing events or changing polling", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const http = yield* HttpClient.HttpClient;
        const calendarId = SecureRandom.uuidV4Unsafe();
        const params = { calendarId };
        const url = "https://fixture.example.test/private-original/feed.ics";
        const redirect = "https://fixture.example.test/private-hop/feed.ics";
        const target = "https://fixture.example.test/private-target/feed.ics";
        const body = ics(vevent("assembly", "School assembly"));
        const value = calendar({ id: calendarId, name: "School" });
        const source = "ics" as const;
        fake.replies.set(url, { kind: "redirect", location: redirect });
        fake.replies.set(redirect, { kind: "redirect", location: target });
        fake.replies.set(target, { kind: "snapshot", body, etag: '"good"' });

        const created = yield* client.calendars.create({
          payload: { value, source, ownerId: null, enabled: false, pollIntervalSeconds: 600, url },
        });

        assert.isDefined(created.sync);
        const original = yield* client.events.list({ params });
        const refresh = HttpClientRequest.post(`/api/calendars/${calendarId}/refresh`);

        const expectChange = <A, E>(write: Effect.Effect<A, E>) =>
          Effect.gen(function* () {
            const stream = yield* client.changes.stream();

            const changes = yield* stream.pipe(
              Stream.tap((change) => (change === "ready" ? write : Effect.void)),
              Stream.take(2),
              Stream.runCollect,
            );

            assert.deepEqual(changes, ["ready", "changed"]);
          });

        fake.replies.set(target, {
          kind: "snapshot",
          body: ics(
            vevent(
              "unsafe",
              `Copied source https://bookmark.example.test/?a=${encodeURIComponent(redirect)}&b=https://public.example.test/`,
            ),
          ),
          etag: '"invalid"',
        });

        yield* expectChange(
          Effect.gen(function* () {
            const response = yield* http.execute(refresh);
            assert.equal(response.status, 422);
            assert.deepEqual(
              yield* response.json,
              Schema.encodeSync(Schema.toCodecJson(SubscriptionFeedError))(
                new SubscriptionFeedError({
                  message: "Feed events contain the subscription address",
                }),
              ),
            );
          }),
        );

        const failed = yield* client.calendars.get({ params });
        assert.equal(failed.version, created.version);
        assert.deepEqual(failed.sync, {
          ...created.sync,
          lastError: "Feed events contain the subscription address",
        });
        assert.deepEqual(yield* client.events.list({ params }), original);

        const { extra: _extra, ...metadata } = created.value;

        const member = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Ada", colour: "green" },
        });

        const ownerWrite = { value: metadata, source, ownerId: member.id, version: failed.version };
        const requestsBeforeOwner = fake.requests.length;

        yield* expectChange(client.calendars.update({ params, payload: ownerWrite }));
        assert.lengthOf(fake.requests, requestsBeforeOwner);
        const assigned = yield* client.calendars.get({ params });
        assert.equal(assigned.ownerId, member.id);
        assert.deepEqual(assigned.value, failed.value);
        assert.deepEqual(assigned.sync, failed.sync);
        assert.instanceOf(
          yield* client.calendars.update({ params, payload: ownerWrite }).pipe(Effect.flip),
          Conflict,
        );

        const owned = yield* client.events.occurrences({
          query: { ...occurrenceRange, members: [member.id] },
        });

        assert.deepEqual(
          owned.map(({ event }) => event.title),
          ["School assembly"],
        );

        fake.replies.set(target, { kind: "snapshot", body, etag: '"good"' });
        yield* TestClock.adjust("1 second");
        yield* expectChange(client.calendars.refresh({ params }));
        const recovered = yield* client.calendars.get({ params });
        assert.equal(fake.requests.at(-1)?.etag, '"good"');
        assert.equal(recovered.version, assigned.version);
        assert.equal(recovered.ownerId, member.id);
        assert.isNull(recovered.sync?.lastError);
        assert.notEqual(recovered.sync?.lastSyncAt, created.sync?.lastSyncAt);
        assert.isFalse(recovered.sync?.enabled);
        assert.isNull(recovered.sync?.nextAttemptAt);
        assert.equal(recovered.sync?.pollIntervalSeconds, 600);
        assert.deepEqual(yield* client.events.list({ params }), original);

        for (const output of [failed, assigned, recovered, yield* client.calendars.list(), owned]) {
          assert.notMatch(JSON.stringify(output), /private-original|private-hop|private-target/);
        }

        const unassigned = yield* client.calendars.update({
          params,
          payload: { ...ownerWrite, ownerId: null, version: recovered.version },
        });

        assert.isNull(unassigned.ownerId);
        assert.deepEqual(unassigned.sync, recovered.sync);
        assert.deepEqual(
          yield* client.events.occurrences({ query: { ...occurrenceRange, members: [member.id] } }),
          [],
        );

        yield* client.calendars.remove({ params, query: { version: unassigned.version } });
        yield* client.members.remove({
          params: { memberId: member.id },
          query: { version: member.version },
        });
      }),
    );

    it.effect("omits configured and redirected feed addresses from exported metadata", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const calendarId = SecureRandom.uuidV4Unsafe();
        const params = { calendarId };
        const configured = "https://source.example.test/hidden-source/feed.ics/?view=public";
        const effective = "https://cdn.example.test/hidden-target/feed.ics?view=public";
        fake.replies.set(configured, { kind: "redirect", location: effective });
        fake.replies.set(effective, {
          kind: "snapshot",
          etag: '"metadata"',
          body: ics(
            `SOURCE:${effective}`,
            "URL:webcal://source.example.test/hidden-source/feed.ics?view=public",
            `X-FROM;X-SECRET="${configured}";X-KEEP=yes:Keep this property`,
            'X-WR-CALNAME;X-ADDRESS="https://CDN.example.test:443/hidden-target/feed.ics/?view=public":Name',
            "BEGIN:VJOURNAL",
            "X-NOTE:Keep this component",
            `X-FEED:Fetched from ${effective}`,
            "END:VJOURNAL",
            vevent(
              "private-metadata",
              "Visible event",
              `X-ORIGIN:Fetched from ${configured}`,
              "BEGIN:VALARM",
              `X-FEED:${effective}`,
              "X-NOTE:Keep this alarm",
              "END:VALARM",
            ),
          ),
        });

        const created = yield* client.calendars.create({
          payload: {
            value: calendar({ id: calendarId }),
            source: "ics",
            ownerId: null,
            url: configured,
          },
        });

        const listed = yield* client.calendars.list();
        const exported = (yield* client.calendars.exportIcs({ params })).replace(/\r?\n[ \t]/g, "");
        const event = yield* client.events.get({ params: { ...params, uid: "private-metadata" } });
        yield* client.calendars.remove({ params, query: { version: created.version } });

        for (const output of [
          JSON.stringify(created),
          JSON.stringify(listed),
          JSON.stringify(event),
          exported,
        ]) {
          assert.notMatch(output, /hidden-source|hidden-target/);
        }

        assert.include(exported, "X-FROM;X-KEEP=yes:Keep this property");
        assert.include(exported, "X-NOTE:Keep this component");
        assert.include(exported, "X-NOTE:Keep this alarm");
      }),
    );

    it.effect("rejects direct private feeds and public redirects to private feeds with 422", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const privateUrl = "http://127.0.0.1/private-destination.ics";
        const publicUrl = "https://public.example.test/private-origin.ics";
        fake.replies.set(publicUrl, { kind: "redirect", location: privateUrl });
        fake.replies.set(privateUrl, { kind: "snapshot", body: ics(), etag: '"unexpected"' });
        const first = fake.requests.length;

        for (const url of [privateUrl, publicUrl]) {
          const calendarId = SecureRandom.uuidV4Unsafe();

          const result = yield* client.calendars.create({
            payload: { value: calendar({ id: calendarId }), source: "ics", ownerId: null, url },
            responseMode: "response-only",
          });

          assert.equal(result.status, 422);
          const body = yield* result.text;
          assert.include(body, "Feed destination is on a blocked network");
          assert.notMatch(body, /private-destination|private-origin|127\.0\.0\.1/);
          assert.instanceOf(
            yield* client.calendars.get({ params: { calendarId } }).pipe(Effect.flip),
            NotFound,
          );
        }

        assert.deepEqual(
          fake.requests.slice(first).map(({ url }) => url),
          [publicUrl],
        );
      }),
    );

    it.effect("keeps unrelated requests moving while serializing refreshes of one calendar", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const a = "https://calendar.example.test/slow.ics";
        const b = "https://calendar.example.test/fast.ics";

        const subscribe = (url: string) => {
          fake.replies.set(url, { kind: "snapshot", body: ics(), etag: '"1"' });

          return client.calendars.create({
            payload: {
              value: calendar({ id: SecureRandom.uuidV4Unsafe() }),
              source: "ics",
              ownerId: null,
              url,
              enabled: false,
            },
          });
        };

        const slow = yield* subscribe(a);
        const fast = yield* subscribe(b);

        const local = yield* client.calendars.create({
          payload: {
            value: calendar({ id: SecureRandom.uuidV4Unsafe() }),
            source: "local",
            ownerId: null,
          },
        });

        const arrived = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();
        const start = fake.requests.length;
        yield* Effect.addFinalizer(() => Deferred.succeed(release, undefined));
        fake.replies.set(a, {
          kind: "snapshot",
          body: ics(vevent("slow", "Updated slow feed")),
          etag: '"2"',
          ready: Deferred.succeed(arrived, undefined).pipe(Effect.andThen(Deferred.await(release))),
        });

        const slowParams = { calendarId: slow.value.id };
        const refreshSlow = client.calendars.refresh({ params: slowParams });
        const first = yield* Effect.forkChild(refreshSlow);
        yield* Deferred.await(arrived);
        const second = yield* Effect.forkChild(refreshSlow, { startImmediately: true });
        const fastParams = { calendarId: fast.value.id };

        yield* TestClock.withLive(
          Effect.all(
            [
              client.calendars.refresh({ params: fastParams }),
              client.calendars.remove({
                params: { calendarId: local.value.id },
                query: { version: local.version },
              }),
            ],
            { concurrency: "unbounded" },
          ).pipe(Effect.timeout("2 seconds")),
        );

        assert.deepEqual(
          fake.requests
            .slice(start)
            .filter(({ url }) => url === a)
            .map(({ etag }) => etag),
          ['"1"'],
        );
        yield* Deferred.succeed(release, undefined);
        const [refreshed, rechecked] = yield* Effect.all([Fiber.join(first), Fiber.join(second)]);
        assert.equal(rechecked.version, refreshed.version);
        assert.deepEqual(
          fake.requests
            .slice(start)
            .filter(({ url }) => url === a)
            .map(({ etag }) => etag),
          ['"1"', '"2"'],
        );
        yield* client.calendars.remove({
          params: slowParams,
          query: { version: rechecked.version },
        });
        yield* client.calendars.remove({ params: fastParams, query: { version: fast.version } });
      }),
    );

    it.effect("reads each calendar and its owner together in one SQL statement", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const calendarId = SecureRandom.uuidV4Unsafe();
        const params = { calendarId };

        const member = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Owner", colour: "purple" },
        });

        const initial = yield* client.calendars.create({
          payload: { value: calendar({ id: calendarId }), source: "local", ownerId: null },
        });

        const current = yield* client.calendars.update({
          params,
          payload: {
            ...initial,
            value: { ...initial.value, name: "Renamed" },
            ownerId: member.id,
          },
        });

        statements.length = 0;
        assert.deepEqual(yield* client.calendars.get({ params }), current);
        assert.lengthOf(statements, 1);
        assert.match(statements[0]?.[0] ?? "", /LEFT JOIN "fridgedoor_calendar_owners"/);

        statements.length = 0;
        assert.deepInclude(yield* client.calendars.list(), current);
        assert.lengthOf(statements, 1);
        assert.match(statements[0]?.[0] ?? "", /LEFT JOIN "fridgedoor_calendar_owners"/);

        yield* client.calendars.remove({ params, query: { version: current.version } });
        yield* client.members.remove({
          params: { memberId: member.id },
          query: { version: member.version },
        });
      }),
    );

    it.effect("rejects occurrence filters with more than 200 calendar or member IDs", () =>
      Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient;
        const ids = Array.from({ length: 201 }, (_, index) => String(index));

        for (const filter of ["calendars", "members"]) {
          const request = HttpClientRequest.get("/api/occurrences", {
            urlParams: { ...occurrenceRange, [filter]: ids },
          });

          const response = yield* http.execute(request);
          assert.strictEqual(response.status, 400);

          const atLimit = HttpClientRequest.setUrlParams(request, {
            ...occurrenceRange,
            [filter]: ids.slice(0, 200),
          });

          assert.strictEqual((yield* http.execute(atLimit)).status, 200);
        }
      }),
    );

    it.effect("expands occurrences for a member who owns 34,000 calendars", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const { calendars } = yield* calendarTables({ tablePrefix });

        const member = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Owner", colour: "purple" },
        });

        const prefix = member.id + "-";
        const calendarId = prefix + "34000";
        const template = JSON.stringify(calendar({ id: "CALENDAR_ID" }));

        yield* sql.withTransaction(
          Effect.gen(function* () {
            yield* sql`
            WITH RECURSIVE ids(id) AS (
              SELECT 1 UNION ALL SELECT id + 1 FROM ids WHERE id < 34000
            )
            INSERT INTO ${sql(calendars)} (id, data, version)
            SELECT ${prefix} || CAST(id AS TEXT),
              REPLACE(${template}, 'CALENDAR_ID', ${prefix} || CAST(id AS TEXT)), 'initial'
            FROM ids
          `;
            yield* sql`
            INSERT INTO ${sql(ownersTable)} (namespace, calendar_id, member_id, source)
            SELECT ${tablePrefix}, id, ${member.id}, 'local' FROM ${sql(calendars)}
            WHERE id LIKE ${prefix + "%"}
          `;
          }),
        );

        yield* Effect.gen(function* () {
          const master = event({ calendarId });
          yield* client.events.create({
            params: { calendarId },
            payload: { event: master, overrides: [] },
          });
          const query = { ...occurrenceRange, members: [member.id] };
          const found = yield* client.events.occurrences({ query });
          assert.deepEqual(
            found.map(({ event }) => event.calendarId),
            [calendarId],
          );
          assert.deepEqual(
            yield* client.events.occurrences({ query: { ...query, calendars: ["missing"] } }),
            [],
          );
        }).pipe(
          Effect.ensuring(
            sql
              .withTransaction(
                Effect.gen(function* () {
                  yield* sql`DELETE FROM ${sql(ownersTable)} WHERE namespace = ${tablePrefix} AND member_id = ${member.id}`;
                  yield* sql`DELETE FROM ${sql(calendars)} WHERE id LIKE ${prefix + "%"}`;
                }),
              )
              .pipe(Effect.orDie),
          ),
        );

        yield* client.members.remove({
          params: { memberId: member.id },
          query: { version: member.version },
        });
      }),
    );

    it.effect(
      "limits fixed-length and chunked ICS uploads by bytes before parsing or checking the version",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const http = yield* HttpClient.HttpClient;
          const calendarId = SecureRandom.uuidV4Unsafe();
          const params = { calendarId };

          const created = yield* client.calendars.create({
            payload: { value: calendar({ id: calendarId }), source: "local", ownerId: null },
          });

          const oversized = "é".repeat(uploadLimit / 2 + 1);
          const stale = { version: "stale" };

          const fixed = yield* client.calendars
            .importIcs({
              params,
              query: stale,
              payload: oversized,
            })
            .pipe(Effect.flip);

          assert.instanceOf(fixed, IcsUploadTooLarge);
          assert.strictEqual(fixed.limit, uploadLimit);

          const encoder = new TextEncoder();

          const chunks = Stream.make(
            encoder.encode(oversized.slice(0, 400)),
            encoder.encode(oversized.slice(400)),
          );

          const chunked = HttpClientRequest.post(`/api/calendars/${calendarId}/import`, {
            urlParams: stale,
          }).pipe(
            HttpClientRequest.bodyStream(chunks, { contentType: "text/calendar; charset=utf-8" }),
          );

          const response = yield* http.execute(chunked);
          assert.strictEqual(response.status, 413);
          const error = yield* Schema.decodeUnknownEffect(IcsUploadTooLarge)(yield* response.json);
          assert.strictEqual(error.limit, uploadLimit);
          assert.deepEqual(yield* client.calendars.get({ params }), created);

          const head =
            "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:small-upload\r\nDTSTART:20260101T090000Z\r\nSUMMARY:";

          const tail = "\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
          const payload = head + "x".repeat(uploadLimit - head.length - tail.length - 1) + tail;
          assert.strictEqual(encoder.encode(payload).byteLength, uploadLimit - 1);

          const imported = yield* client.calendars.importIcs({
            params,
            query: { version: created.version },
            payload,
          });

          assert.strictEqual(imported.imported, 1);
          yield* client.calendars.remove({ params, query: { version: imported.version } });
        }),
    );

    it.effect(
      "maps invalid preserved ICS writes to 400 and malformed stored feeds to a typed 500",
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const { calendars } = yield* calendarTables({ tablePrefix });
          const calendarId = SecureRandom.uuidV4Unsafe();
          const params = { calendarId };
          const value = calendar({ id: calendarId });
          const payload = { value, source: "local" as const, ownerId: null };
          const invalid = { ...value, extra: { components: ["garbage"] } };

          assert.instanceOf(
            yield* client.calendars
              .create({ payload: { ...payload, value: invalid } })
              .pipe(Effect.flip),
            InvalidCalendarRequest,
          );
          const created = yield* client.calendars.create({ payload });
          assert.include(yield* client.calendars.exportIcs({ params }), "BEGIN:VCALENDAR");
          yield* sql`UPDATE ${sql(calendars)} SET data = ${JSON.stringify(invalid)} WHERE id = ${calendarId}`;
          assert.instanceOf(
            yield* client.calendars.exportIcs({ params }).pipe(Effect.flip),
            CalendarFeedUnavailable,
          );
          yield* client.calendars.remove({ params, query: { version: created.version } });
        }),
    );

    it.effect("serves overrides and all edit scopes with optimistic versions", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const calendarId = SecureRandom.uuidV4Unsafe();

        const { id: ownerId, version: memberVersion } = yield* client.members.create({
          payload: { id: SecureRandom.uuidV4Unsafe(), name: "Morgan", colour: "purple" },
        });

        yield* client.calendars.create({
          payload: { value: calendar({ id: calendarId }), source: "local", ownerId },
        });

        const master = event({
          calendarId,
          uid: "daily/test@home",
          location: "Pool",
          description: "Bring water.\r\nMeet by the gate.",
          rrule: { freq: "DAILY", count: 4 },
        });

        const params = { calendarId, uid: master.uid };

        const created = yield* client.events.create({
          params: { calendarId },
          payload: { event: master, overrides: [] },
        });

        assert.deepEqual(yield* client.events.get({ params }), created);
        assert.strictEqual(created.value.event.description, "Bring water.\r\nMeet by the gate.");
        assert.strictEqual(created.value.event.location, "Pool");
        const { location: _location, ...withoutLocation } = master;

        const replaced = yield* client.events.update({
          params,
          payload: {
            value: { event: { ...withoutLocation, description: "Replacement" }, overrides: [] },
            version: created.version,
          },
        });

        assert.notProperty(replaced.value.event, "location");
        const staleRequest = { params, payload: created };
        assert.strictEqual(
          (yield* client.events.update({ ...staleRequest, responseMode: "response-only" })).status,
          409,
        );
        assert.instanceOf(yield* client.events.update(staleRequest).pipe(Effect.flip), Conflict);

        const timeZone = "UTC";
        const dayTwo = utc("2026-01-02T09:00:00Z");

        const [edited] = yield* client.events.edit({
          params,
          payload: {
            version: replaced.version,
            timeZone,
            edit: {
              scope: "this",
              recurrenceId: dayTwo,
              patch: { title: "Override", description: "", location: "Room 4" },
            },
          },
        });

        assert.isDefined(edited);

        const query = {
          from: "2026-01-01T00:00:00Z",
          to: "2026-01-05T00:00:00Z",
          timeZone,
          calendars: [calendarId, "other"],
          members: [ownerId],
        };

        const occurrences = yield* client.events.occurrences({ query });
        assert.lengthOf(occurrences, 4);
        assert.strictEqual(occurrences[1]?.event.title, "Override");
        assert.isTrue(occurrences[1]?.overridden);
        assert.strictEqual(occurrences[1]?.event.location, "Room 4");
        assert.strictEqual(occurrences[1]?.event.description, "");
        assert.strictEqual(occurrences[2]?.event.description, "Replacement");
        assert.deepEqual(
          yield* client.events.occurrences({ query: { ...query, members: ["missing"] } }),
          [],
        );
        assert.strictEqual(
          (yield* client.events.occurrences({
            query: { ...query, from: "invalid" },
            responseMode: "response-only",
          })).status,
          400,
        );

        const [old, following] = yield* client.events.edit({
          params,
          payload: {
            version: edited.version,
            timeZone,
            edit: {
              scope: "following",
              recurrenceId: utc("2026-01-03T09:00:00Z"),
              patch: { title: "Split", description: "" },
              newUid: "following",
            },
          },
        });

        assert.isDefined(old);
        assert.isDefined(following);
        assert.strictEqual(following.value.event.uid, "following");
        assert.strictEqual(following.value.event.description, "");
        assert.strictEqual(
          (yield* client.events.get({ params })).value.event.rrule?.until?.value,
          dayTwo.value,
        );

        const [renamed] = yield* client.events.edit({
          params,
          payload: {
            version: old.version,
            timeZone,
            edit: {
              scope: "all",
              patch: { title: "Renamed", description: "New instructions", location: "" },
            },
          },
        });

        assert.isDefined(renamed);
        assert.strictEqual(renamed.value.overrides[0]?.patch?.title, "Override");
        assert.strictEqual(renamed.value.event.location, "");
        assert.strictEqual(renamed.value.overrides[0]?.patch?.description, "");
        assert.strictEqual(renamed.value.overrides[0]?.patch?.location, "Room 4");

        const [cancelled] = yield* client.events.edit({
          params,
          payload: {
            version: renamed.version,
            timeZone,
            edit: { scope: "this", recurrenceId: dayTwo, patch: null },
          },
        });

        assert.isDefined(cancelled);
        const final = yield* client.events.occurrences({ query });
        assert.deepEqual(
          final.map((item) => item.event.title),
          ["Renamed", "Split", "Split"],
        );
        assert.lengthOf(yield* client.events.list({ params: { calendarId } }), 2);
        yield* client.events.remove({ params, query: { version: cancelled.version } });
        assert.instanceOf(yield* client.events.get({ params }).pipe(Effect.flip), NotFound);

        const current = yield* client.calendars.get({ params: { calendarId } });
        yield* client.calendars.remove({
          params: { calendarId },
          query: { version: current.version },
        });
        yield* client.members.remove({
          params: { memberId: ownerId },
          query: { version: memberVersion },
        });
      }),
    );

    it.effect("requires a version and an explicit matching scope for local event removal", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const http = yield* HttpClient.HttpClient;
        const calendarId = SecureRandom.uuidV4Unsafe();
        const uid = allocateAppEventUid();
        const params = { calendarId, uid };
        yield* client.calendars.create({
          payload: { value: calendar({ id: calendarId }), source: "local", ownerId: null },
        });
        const base = event({ calendarId, uid });

        const original = yield* client.events.create({
          params,
          payload: { event: base, overrides: [] },
        });

        for (const body of [
          {},
          { scope: "one-off" },
          { scope: "all", version: original.version },
        ]) {
          const response = yield* http.execute(
            HttpClientRequest.post(`/api/calendars/${calendarId}/events/${uid}/remove`).pipe(
              HttpClientRequest.bodyJsonUnsafe(body),
            ),
          );

          assert.equal(response.status, 400);
        }

        const remove = (scope: "one-off" | "series", version: string) =>
          client.events.removeLocal({
            params,
            payload:
              scope === "series"
                ? { scope, version, reviewedExceptionCount: 0 }
                : { scope, version },
          });

        assert.instanceOf(yield* Effect.flip(remove("one-off", "stale")), Conflict);
        assert.instanceOf(
          yield* Effect.flip(remove("series", original.version)),
          InvalidCalendarRequest,
        );
        assert.deepEqual(yield* client.events.get({ params }), original);
        yield* remove("one-off", original.version);
        assert.instanceOf(yield* Effect.flip(remove("one-off", original.version)), NotFound);

        const series = yield* client.events.create({
          params,
          payload: { event: { ...base, rrule: { freq: "WEEKLY" } }, overrides: [] },
        });

        assert.instanceOf(yield* Effect.flip(remove("series", original.version)), Conflict);
        assert.instanceOf(
          yield* Effect.flip(remove("one-off", series.version)),
          InvalidCalendarRequest,
        );

        const mixedScope = yield* http.execute(
          HttpClientRequest.post(`/api/calendars/${calendarId}/events/${uid}/remove`).pipe(
            HttpClientRequest.bodyJsonUnsafe({
              scope: "series",
              version: series.version,
              reviewedExceptionCount: 0,
              recurrenceId: base.start,
            }),
          ),
        );

        assert.equal(mixedScope.status, 400);
        assert.deepEqual(yield* client.events.get({ params }), series);
        yield* remove("series", series.version);
        assert.instanceOf(yield* Effect.flip(client.events.get({ params })), NotFound);
      }),
    );

    it.effect(
      "cancels the original recurrence key of a moved occurrence and retains all patches",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const calendarId = SecureRandom.uuidV4Unsafe();
          const params = { calendarId, uid: allocateAppEventUid() };
          const start = utc("2026-01-01T09:00:00Z");
          const recurrenceId = utc("2026-01-02T09:00:00Z");
          const movedStart = utc("2026-01-03T09:00:00Z");

          const moved = {
            recurrenceId,
            cancelled: false,
            patch: { start: movedStart, title: "Moved" },
          };

          const other = {
            recurrenceId: movedStart,
            cancelled: false,
            patch: { title: "Another occurrence" },
          };

          const earlier = { recurrenceId: start, cancelled: true as const };
          const master = event({ ...params, start, rrule: { freq: "DAILY" } });

          yield* client.calendars.create({
            payload: { value: calendar({ id: calendarId }), source: "local", ownerId: null },
          });

          const { version } = yield* client.events.create({
            params,
            payload: { event: master, overrides: [earlier, moved, other] },
          });

          const query = { ...occurrenceRange, to: "2026-01-04T00:00:00Z", calendars: [calendarId] };
          const before = yield* client.events.occurrences({ query });
          assert.sameDeepMembers(
            before.map(({ event: { title }, recurrenceId }) => [title, recurrenceId]),
            [
              ["Moved", recurrenceId],
              ["Another occurrence", movedStart],
            ],
          );

          const cancel = (version: string, recurrenceId = moved.recurrenceId) =>
            client.events.removeLocal({
              params,
              payload: { scope: "occurrence", version, recurrenceId },
            });

          assert.instanceOf(yield* Effect.flip(cancel("stale")), Conflict);
          assert.instanceOf(
            yield* Effect.flip(cancel(version, utc("2026-01-03T10:00:00Z"))),
            InvalidCalendarRequest,
          );
          yield* cancel(version);
          const current = yield* client.events.get({ params });
          assert.notEqual(current.version, version);
          assert.deepEqual(current.value, {
            event: master,
            overrides: [earlier, { ...moved, cancelled: true }, other],
          });
          assert.instanceOf(yield* Effect.flip(cancel(version)), Conflict);
          assert.instanceOf(yield* Effect.flip(cancel(current.version)), InvalidCalendarRequest);
          assert.deepEqual(
            yield* client.events.occurrences({ query }),
            before.filter(({ event }) => event.title !== "Moved"),
          );
          assert.deepEqual(yield* client.events.get({ params }), current);
        }),
    );

    it.effect(
      "requires the reviewed exception count and version before deleting a local series",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const http = yield* HttpClient.HttpClient;
          const calendarId = SecureRandom.uuidV4Unsafe();
          const uid = allocateAppEventUid();
          const params = { calendarId, uid };
          const master = event({ ...params, rrule: { freq: "DAILY" } });

          const edited = {
            recurrenceId: master.start,
            cancelled: false,
            patch: { title: "Local edit" },
          };

          const cancelled = {
            recurrenceId: utc("2026-01-02T09:00:00Z"),
            cancelled: true,
            patch: { title: "Earlier edit before cancellation" },
          };

          yield* client.calendars.create({
            payload: { value: calendar({ id: calendarId }), source: "local", ownerId: null },
          });

          const stored = yield* client.events.create({
            params,
            payload: { event: master, overrides: [edited, cancelled] },
          });

          const remove = (version: string, reviewedExceptionCount: number) =>
            client.events.removeLocal({
              params,
              payload: { scope: "series", version, reviewedExceptionCount },
            });

          const unreviewed = yield* http.execute(
            HttpClientRequest.post(`/api/calendars/${calendarId}/events/${uid}/remove`).pipe(
              HttpClientRequest.bodyJsonUnsafe({ scope: "series", version: stored.version }),
            ),
          );

          assert.equal(unreviewed.status, 400);
          assert.instanceOf(yield* Effect.flip(remove(stored.version, 0)), InvalidCalendarRequest);
          assert.instanceOf(yield* Effect.flip(remove(stored.version, 3)), InvalidCalendarRequest);
          assert.deepEqual(yield* client.events.get({ params }), stored);

          const updated = yield* client.events.update({
            params,
            payload: {
              version: stored.version,
              value: {
                event: master,
                overrides: [{ ...edited, patch: { title: "Concurrent edit" } }, cancelled],
              },
            },
          });

          assert.instanceOf(yield* Effect.flip(remove(stored.version, 2)), Conflict);
          assert.deepEqual(yield* client.events.get({ params }), updated);
          yield* remove(updated.version, 2);
          assert.instanceOf(yield* Effect.flip(client.events.get({ params })), NotFound);
        }),
    );

    it.effect(
      "rejects whole-series removal when only a detached imported exception is stamped",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const calendarId = SecureRandom.uuidV4Unsafe();
          const uid = allocateAppEventUid();
          const params = { calendarId, uid };
          yield* client.calendars.create({
            payload: { value: calendar({ id: calendarId }), source: "local", ownerId: null },
          });
          yield* client.events.create({
            params,
            payload: { event: event({ ...params, rrule: { freq: "DAILY" } }), overrides: [] },
          });

          const snapshot = yield* client.calendars.get({ params: { calendarId } });
          yield* client.calendars.importIcs({
            params: { calendarId },
            query: { version: snapshot.version },
            payload: ics(vevent(uid, "Imported exception", "RECURRENCE-ID:20260102T090000Z")),
          });
          const stored = yield* client.events.get({ params });
          assert.isUndefined(stored.value.event.dtstamp);
          assert.isDefined(stored.value.overrides[0]?.patch?.dtstamp);
          assert.instanceOf(
            yield* Effect.flip(
              client.events.removeLocal({
                params,
                payload: { scope: "series", version: stored.version, reviewedExceptionCount: 1 },
              }),
            ),
            InvalidCalendarRequest,
          );
          assert.deepEqual(yield* client.events.get({ params }), stored);
        }),
    );

    it.effect(
      "requires the canonical original key for an occurrence in a daylight-saving gap",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const calendarId = SecureRandom.uuidV4Unsafe();
          const params = { calendarId, uid: allocateAppEventUid() };
          const timeZone = "America/Los_Angeles";
          const start = zoned("2026-03-07T02:30:00", timeZone);
          const recurrenceId = zoned("2026-03-08T02:30:00", timeZone);
          const alias = utc("2026-03-08T10:30:00Z");
          yield* client.calendars.create({
            payload: {
              value: calendar({ id: calendarId, timeZone }),
              source: "local",
              ownerId: null,
            },
          });

          const { version } = yield* client.events.create({
            params,
            payload: {
              event: event({ ...params, start, rrule: { freq: "DAILY" } }),
              overrides: [],
            },
          });

          const cancel = (recurrenceId: typeof start | typeof alias) =>
            client.events.removeLocal({
              params,
              payload: { scope: "occurrence", version, recurrenceId },
            });

          assert.instanceOf(yield* Effect.flip(cancel(alias)), InvalidCalendarRequest);
          yield* cancel(recurrenceId);
          assert.deepEqual((yield* client.events.get({ params })).value.overrides, [
            { recurrenceId, cancelled: true, patch: {} },
          ]);
        }),
    );

    it.effect(
      "protects imported and provider events, unsupported rules and non-app series independently",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const calendarId = SecureRandom.uuidV4Unsafe();
          const base = event({ calendarId, uid: allocateAppEventUid() });
          const rule = { freq: "DAILY" } as const;

          const cases: ReadonlyArray<{ event: Event; scope: "one-off" | "occurrence" }> = [
            { event: { ...base, provider: { source: "google" } }, scope: "one-off" },
            {
              event: {
                ...base,
                uid: allocateAppEventUid(),
                provider: { source: "caldav" },
                rrule: rule,
              },
              scope: "occurrence",
            },
            { event: { ...base, uid: "outside-app", rrule: rule }, scope: "occurrence" },
            {
              event: { ...base, uid: allocateAppEventUid(), rrule: { ...rule, count: 5 } },
              scope: "occurrence",
            },
            {
              event: { ...base, uid: allocateAppEventUid(), rdates: [base.start] },
              scope: "one-off",
            },
          ];

          yield* client.calendars.create({
            payload: { value: calendar({ id: calendarId }), source: "local", ownerId: null },
          });

          for (const { event, scope } of cases) {
            const params = { calendarId, uid: event.uid };

            const stored = yield* client.events.create({
              params,
              payload: { event, overrides: [] },
            });

            const { version } = stored;
            assert.instanceOf(
              yield* Effect.flip(
                client.events.removeLocal({
                  params,
                  payload:
                    scope === "occurrence"
                      ? { scope, version, recurrenceId: event.start }
                      : { scope, version },
                }),
              ),
              InvalidCalendarRequest,
            );

            if (scope === "occurrence") {
              assert.instanceOf(
                yield* Effect.flip(
                  client.events.removeLocal({
                    params,
                    payload: { scope: "series", version, reviewedExceptionCount: 0 },
                  }),
                ),
                InvalidCalendarRequest,
              );
            }

            assert.deepEqual(yield* client.events.get({ params }), stored);
          }

          const uid = allocateAppEventUid();
          const snapshot = yield* client.calendars.get({ params: { calendarId } });
          yield* client.calendars.importIcs({
            params: { calendarId },
            query: { version: snapshot.version },
            payload: ics(vevent(uid, "Imported", "RRULE:FREQ=DAILY")),
          });
          const params = { calendarId, uid };
          const imported = yield* client.events.get({ params });
          assert.isDefined(imported.value.event.dtstamp);
          const { version } = imported;
          assert.instanceOf(
            yield* Effect.flip(
              client.events.removeLocal({
                params,
                payload: { scope: "occurrence", version, recurrenceId: imported.value.event.start },
              }),
            ),
            InvalidCalendarRequest,
          );
          assert.instanceOf(
            yield* Effect.flip(
              client.events.removeLocal({
                params,
                payload: { scope: "series", version, reviewedExceptionCount: 0 },
              }),
            ),
            InvalidCalendarRequest,
          );
          assert.deepEqual(yield* client.events.get({ params }), imported);
        }),
    );

    it.effect("imports by UID, exports a text/calendar feed and streams committed changes", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const calendarId = SecureRandom.uuidV4Unsafe();
        const params = { calendarId };

        const initial = yield* client.calendars.create({
          payload: { value: calendar({ id: calendarId }), source: "local", ownerId: null },
        });

        const payload = [
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "PRODID:-//Test//EN",
          "BEGIN:VEVENT",
          "UID:import@example",
          "DTSTAMP:20260101T000000Z",
          "DTSTART:20260102T090000Z",
          "SUMMARY:From ICS",
          "RRULE:FREQ=DAILY;COUNT=2",
          "END:VEVENT",
          "BEGIN:VEVENT",
          "UID:import@example",
          "DTSTAMP:20260101T000000Z",
          "RECURRENCE-ID:20260103T090000Z",
          "DTSTART:20260103T110000Z",
          "SUMMARY:Moved in ICS",
          "END:VEVENT",
          "END:VCALENDAR",
          "",
        ].join("\r\n");

        const stream = yield* client.changes.stream();

        const changes = yield* stream.pipe(
          Stream.tap((change) =>
            change === "ready"
              ? client.calendars.importIcs({ params, query: { version: initial.version }, payload })
              : Effect.void,
          ),
          Stream.take(2),
          Stream.runCollect,
        );

        assert.deepEqual(changes, ["ready", "changed"]);
        const first = yield* client.events.get({ params: { calendarId, uid: "import@example" } });

        const current = yield* client.calendars.get({ params });

        const imported = yield* client.calendars.importIcs({
          params,
          query: { version: current.version },
          payload: payload.replace("From ICS", "Revised"),
        });

        assert.strictEqual(imported.imported, 1);
        assert.notEqual(imported.version, current.version);
        const [stored] = yield* client.events.list({ params });
        assert.notEqual(stored?.version, first.version);

        const [ics, response] = yield* client.calendars.exportIcs({
          params,
          responseMode: "decoded-and-response",
        });

        assert.match(response.headers["content-type"] ?? "", /^text\/calendar/);
        const document = yield* Effect.fromResult(parse(ics));
        assert.deepEqual(
          document.events.map((item) => [item.uid, item.title]),
          [["import@example", "Revised"]],
        );
        assert.strictEqual(document.overrides[0]?.override.patch?.title, "Moved in ICS");
        assert.deepEqual(document.overrides[0]?.override.patch?.start, utc("2026-01-03T11:00:00Z"));
        yield* client.calendars.remove({ params, query: { version: imported.version } });
      }),
    );
  });
});
