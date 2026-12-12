import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it, layer } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict, NotFound, type Change } from "@fridgedoor/domain/calendar";
import type { TaskRecognitionQuery } from "@fridgedoor/domain/task-recognition";
import { AfterCompletionSchedule, OnceSchedule, type TaskDetails } from "@fridgedoor/domain/tasks";
import { Clock, Context, Effect, Layer, Option, Queue, Ref, Result, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { Migrator, SqlClient } from "effect/sql";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../src/api.ts";
import {
  membersTable,
  migrations,
  taskAssigneesTable,
  taskCompletionsTable,
  tasksTable,
} from "../src/migrations/index.ts";
import { clientLayer, layerUrl } from "../src/node/database.ts";
import { IcsFeedPolicyLive } from "../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../src/sync-scheduler.ts";
import { isolatedPostgresUrl } from "./isolated-postgres.ts";

const isolatedDatabase = Effect.fnUntraced(function* (pg: string | undefined) {
  if (pg !== undefined) return yield* isolatedPostgresUrl(pg);

  const directory = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-task-recognition-"))),
    (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
  );

  return join(directory, "household.sqlite");
});

const idleScheduler = SyncScheduler.layer({
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

class ServerTime extends Context.Service<ServerTime, Ref.Ref<number>>()(
  "TaskRecognitionTest/ServerTime",
) {}

const server = (url: string) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const now = yield* Ref.make(Date.parse(firstAt));
      const live = yield* Clock.Clock;

      const currentTimeNanosUnsafe = () => BigInt(Ref.getUnsafe(now)) * 1_000_000n;

      const clock: Clock.Clock = {
        currentTimeMillisUnsafe: () => Ref.getUnsafe(now),
        currentTimeMillis: Ref.get(now),
        currentTimeNanosUnsafe,
        currentTimeNanos: Effect.sync(currentTimeNanosUnsafe),
        monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
        monotonicTimeNanos: live.monotonicTimeNanos,
        sleep: (duration) => live.sleep(duration),
      };

      return HttpRouter.serve(apiLayer(idleScheduler), {
        disableListenLog: true,
        disableLogger: true,
        middleware: Effect.provideService(Clock.Clock, clock),
      }).pipe(
        Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
        Layer.provideMerge(NodeHttpServer.layerTest),
        Layer.provideMerge(Layer.succeed(ServerTime, now)),
      );
    }),
  );

const client = HttpApiClient.make(FridgedoorApi);

const zone = { timeZone: "UTC" };

const firstDay = "2026-12-12";

const secondDay = "2026-12-13";

const firstAt = `${firstDay}T09:00:00Z`;

const target = { taskId: "personal", occurrenceKey: "once", partOfDay: null, memberId: "ada" };

const member = { id: "ada", name: "Ada", colour: "blue" };

const details = {
  title: "Put dishes away",
  assignees: [member.id],
  completion: "each",
  partsOfDay: [],
  schedule: OnceSchedule.make({}),
  position: 0,
} satisfies TaskDetails;

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", url: undefined },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", url: pg }]),
])("Task recognition API on $dialect", ({ url }) => {
  const testServer = Layer.unwrap(Effect.map(isolatedDatabase(url), server));

  layer(testServer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect(
      "lists only done personal slots and binds approval to every part of their identity",
      () =>
        Effect.gen(function* () {
          const { members, tasks, taskRecognition } = yield* client;
          const http = yield* HttpClient.HttpClient;
          const list = (query: TaskRecognitionQuery = {}) => taskRecognition.list({ query });
          const personal = { ...target, partOfDay: "morning" } as const;
          const afternoon = { ...target, partOfDay: "afternoon" } as const;

          yield* members.create({ payload: member });
          yield* members.create({ payload: { id: "sam", name: "Sam", colour: "green" } });
          yield* tasks.create({
            payload: {
              ...details,
              id: personal.taskId,
              assignees: ["ada", "sam"],
              partsOfDay: ["morning", "afternoon"],
            },
          });
          yield* tasks.create({ payload: { ...details, id: "shared", completion: "any" } });
          yield* tasks.create({ payload: { ...details, id: "unassigned", assignees: [] } });
          yield* tasks.create({ payload: { ...details, id: "other" } });
          assert.deepEqual(yield* list(), []);

          for (const payload of [
            { ...personal, status: "done" },
            { ...afternoon, status: "done" },
            { ...personal, memberId: "sam", status: "skipped" },
            { ...target, taskId: "other", status: "done" },
            { ...target, taskId: "shared", status: "done" },
            { ...target, taskId: "unassigned", status: "done" },
          ] as const) {
            const [completed, response] = yield* tasks.complete({
              payload,
              query: zone,
              responseMode: "decoded-and-response",
            });

            assert.deepEqual(completed, payload);
            assert.deepEqual(yield* response.json, payload);
          }

          const candidates = yield* list();
          assert.lengthOf(candidates, 3);
          assert.isTrue(candidates.every((item) => item.starredAt === null));
          assert.deepEqual(yield* list({ memberId: "sam" }), []);
          const ada = yield* list({ memberId: "ada", taskId: target.taskId });
          assert.lengthOf(ada, 2);
          const candidate = ada.find((item) => item.partOfDay === personal.partOfDay);
          assert.isDefined(candidate);
          const approval = { ...personal, completionVersion: candidate.completionVersion };

          const award = HttpClientRequest.put("/api/task-recognition");

          for (const payload of [
            personal,
            { ...approval, memberId: null },
            { ...approval, completionVersion: "bogus" },
          ]) {
            assert.equal(
              (yield* http.execute(award.pipe(HttpClientRequest.bodyJsonUnsafe(payload)))).status,
              400,
            );
          }

          for (const changes of [
            { memberId: "sam" },
            { partOfDay: "afternoon" },
            { occurrenceKey: "unknown" },
            { taskId: "other", partOfDay: null },
            { taskId: "shared", partOfDay: null },
            { taskId: "unassigned", partOfDay: null },
          ] as const) {
            const payload = { ...approval, ...changes };
            const error = yield* taskRecognition.award({ payload }).pipe(Effect.flip);
            assert.deepEqual(error, new Conflict({ id: payload.taskId }));
          }

          const response = yield* http.execute(
            award.pipe(HttpClientRequest.bodyJsonUnsafe(approval)),
          );

          assert.equal(response.status, 200);
          const updated = yield* list();
          const credited = updated.filter((item) => item.starredAt !== null);
          assert.lengthOf(credited, 1);
          assert.deepInclude(credited[0], approval);
          assert.deepEqual(yield* response.json, credited[0]);
        }),
    );

    it.effect("expires approvals across undo and status changes, even at the same timestamp", () =>
      Effect.gen(function* () {
        const { members, tasks, taskRecognition } = yield* client;
        const now = yield* ServerTime;

        yield* members.create({ payload: member });
        yield* tasks.create({ payload: { ...details, id: target.taskId } });

        const complete = tasks.complete({ query: zone, payload: { ...target, status: "done" } });

        const undo = tasks.undo({
          query: {
            ...zone,
            taskId: target.taskId,
            occurrenceKey: target.occurrenceKey,
            memberId: target.memberId,
          },
        });

        const list = taskRecognition.list({ query: {} });

        yield* complete;
        const [first] = yield* list;
        assert.isDefined(first);
        assert.equal(first.completedAt, firstAt);
        assert.isNull(first.starredAt);
        const initialAward = taskRecognition.award({ payload: first });
        const credited = yield* initialAward;

        yield* Ref.update(now, (value) => value + 1000);
        yield* complete;
        assert.deepEqual(yield* list, [credited]);
        assert.deepEqual(yield* initialAward, credited);
        yield* undo;
        yield* undo;
        assert.deepEqual(yield* list, []);
        assert.instanceOf(yield* initialAward.pipe(Effect.flip), Conflict);

        yield* Ref.set(now, Date.parse(firstAt));
        yield* complete;
        const [second] = yield* list;
        assert.isDefined(second);
        assert.isNull(second.starredAt);
        assert.equal(second.completedAt, first.completedAt);
        assert.notEqual(second.completionVersion, first.completionVersion);
        assert.instanceOf(yield* initialAward.pipe(Effect.flip), Conflict);

        const secondAward = taskRecognition.award({ payload: second });
        yield* secondAward;
        yield* tasks.complete({ query: zone, payload: { ...target, status: "skipped" } });
        assert.deepEqual(yield* list, []);
        assert.instanceOf(yield* secondAward.pipe(Effect.flip), Conflict);
        yield* complete;
        const [third] = yield* list;
        assert.isDefined(third);
        assert.isNull(third.starredAt);
        assert.notEqual(third.completionVersion, second.completionVersion);
      }),
    );

    it.effect(
      "serializes concurrent awards and undo and invalidates review clients once per award",
      () =>
        Effect.gen(function* () {
          const { events, members, tasks, taskRecognition } = yield* client;
          yield* members.create({ payload: member });
          const task = yield* tasks.create({ payload: { ...details, id: target.taskId } });
          const complete = tasks.complete({ query: zone, payload: { ...target, status: "done" } });

          const undo = tasks.undo({
            query: {
              ...zone,
              taskId: target.taskId,
              occurrenceKey: target.occurrenceKey,
              memberId: target.memberId,
            },
          });

          const list = taskRecognition.list({ query: {} });

          const stream = yield* events.changes();
          const queue = yield* Queue.unbounded<typeof Change.Type>();
          const next = Queue.take(queue);
          yield* Stream.runForEach(stream, (change) => Queue.offer(queue, change)).pipe(
            Effect.forkScoped,
          );
          assert.equal(yield* next, "ready");

          yield* complete;
          assert.equal(yield* next, "changed");
          const [first] = yield* list;
          assert.isDefined(first);
          const award = taskRecognition.award({ payload: first });

          const [granted, retried] = yield* Effect.all([award, award], {
            concurrency: "unbounded",
          });

          assert.deepEqual(granted, retried);
          assert.isNotNull(granted.starredAt);
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* list, [granted]);

          assert.deepEqual(yield* award, granted);
          assert.instanceOf(
            yield* taskRecognition
              .award({ payload: { ...first, occurrenceKey: "unknown" } })
              .pipe(Effect.flip),
            Conflict,
          );
          assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));

          yield* undo;
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* list, []);
          yield* complete;
          assert.equal(yield* next, "changed");
          const [second] = yield* list;
          assert.isDefined(second);

          const [racingAward] = yield* Effect.all(
            [taskRecognition.award({ payload: second }).pipe(Effect.result), undo],
            { concurrency: "unbounded" },
          );

          if (Result.isFailure(racingAward)) assert.instanceOf(racingAward.failure, Conflict);
          else assert.isNotNull(racingAward.success.starredAt);
          assert.deepEqual(yield* list, []);
          yield* complete;
          assert.instanceOf(
            yield* taskRecognition.award({ payload: second }).pipe(Effect.flip),
            Conflict,
          );

          const [third] = yield* list;
          assert.isDefined(third);
          const finalAward = taskRecognition.award({ payload: third });
          yield* finalAward;
          yield* tasks.remove({ params: { taskId: task.id }, query: { version: task.version } });
          assert.deepEqual(yield* list, []);
          assert.instanceOf(yield* finalAward.pipe(Effect.flip), NotFound);
        }),
    );

    it.effect("keeps credit and stays silent when undo conflicts with a later cycle", () =>
      Effect.gen(function* () {
        const { events, members, tasks, taskRecognition } = yield* client;
        const now = yield* ServerTime;

        yield* members.create({ payload: member });
        yield* tasks.create({
          payload: {
            ...details,
            id: target.taskId,
            schedule: AfterCompletionSchedule.make({ start: firstDay, everyDays: 1 }),
          },
        });

        yield* tasks.complete({
          query: zone,
          payload: { ...target, occurrenceKey: firstDay, status: "done" },
        });
        const list = taskRecognition.list({ query: {} });
        const [first] = yield* list;
        assert.isDefined(first);
        const credit = yield* taskRecognition.award({ payload: first });

        yield* Ref.set(now, Date.parse(`${secondDay}T09:00:00Z`));
        yield* tasks.complete({
          query: zone,
          payload: { ...target, occurrenceKey: secondDay, status: "done" },
        });
        const before = yield* list;
        assert.deepEqual(before[1], credit);

        const stream = yield* events.changes();
        const queue = yield* Queue.unbounded<typeof Change.Type>();
        const next = Queue.take(queue);
        yield* Stream.runForEach(stream, (change) => Queue.offer(queue, change)).pipe(
          Effect.forkScoped,
        );
        assert.equal(yield* next, "ready");

        const failure = yield* tasks
          .undo({
            query: {
              ...zone,
              taskId: target.taskId,
              occurrenceKey: firstDay,
              memberId: target.memberId,
            },
          })
          .pipe(Effect.flip);

        assert.deepEqual(failure, new Conflict({ id: target.taskId }));
        assert.deepEqual(yield* list, before);
        assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));
      }),
    );
  });

  it.effect("upgrades existing completions without awarding stars and persists later awards", () =>
    Effect.gen(function* () {
      const database = yield* isolatedDatabase(url);

      yield* seedBeforeRecognition.pipe(Effect.provide(clientLayer(database)));

      const credited = yield* Effect.gen(function* () {
        const { taskRecognition } = yield* client;
        const candidates = yield* taskRecognition.list({ query: {} });
        assert.lengthOf(candidates, 1);
        const [candidate] = candidates;
        assert.isDefined(candidate);
        assert.deepInclude(candidate, { ...target, completedAt: firstAt, starredAt: null });

        return yield* taskRecognition.award({ payload: candidate });
      }).pipe(Effect.provide(server(database)));

      yield* Effect.gen(function* () {
        const { taskRecognition } = yield* client;
        assert.isNotNull(credited.starredAt);
        assert.deepEqual(yield* taskRecognition.list({ query: {} }), [credited]);
        assert.deepEqual(yield* taskRecognition.award({ payload: credited }), credited);
      }).pipe(Effect.provide(server(database)));
    }),
  );
});

const seedBeforeRecognition = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const prior = Object.fromEntries(
    Object.entries(migrations).filter(([name]) => Number.parseInt(name, 10) < 15),
  );

  yield* Migrator.make({})({ loader: Migrator.fromRecord(prior), table: "fridgedoor_migrations" });
  yield* sql`INSERT INTO ${sql(membersTable)} (id, name, colour, version)
    VALUES (${member.id}, ${member.name}, ${member.colour}, 'initial')`;

  const { assignees, ...stored } = details;

  const cases = [
    { id: target.taskId, slot: assignees[0], status: "done", completion: "each" },
    { id: "old-shared", slot: "", status: "done", completion: "any" },
    { id: "old-skipped", slot: assignees[0], status: "skipped", completion: "each" },
  ] as const;

  for (const { id, slot, status, completion } of cases) {
    yield* sql`INSERT INTO ${sql(tasksTable)} (id, data, version)
      VALUES (${id}, ${JSON.stringify({ ...stored, completion })}, 'initial')`;
    yield* sql`INSERT INTO ${sql(taskAssigneesTable)} (task_id, member_id, position)
      VALUES (${id}, ${member.id}, 0)`;
    yield* sql`INSERT INTO ${sql(taskCompletionsTable)} (
      task_id, occurrence_key, part_of_day, slot, completed_by, status, at, at_ms, local_day
    ) VALUES (${id}, 'once', '', ${slot}, ${member.id}, ${status}, ${firstAt}, ${Date.parse(firstAt)}, ${firstDay})`;
  }
});
