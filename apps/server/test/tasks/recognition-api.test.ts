import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, expect, it, layer } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import type { Change } from "@fridgedoor/domain/changes";
import type { TaskRecognitionQuery } from "@fridgedoor/domain/task-recognition";
import {
  AfterCompletionSchedule,
  OnceSchedule,
  UnknownTaskMember,
  type TaskDetails,
} from "@fridgedoor/domain/tasks";
import { Clock, Context, Effect, Layer, Option, Queue, Ref, Result, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { Migrator, SqlClient } from "effect/sql";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../../src/api.ts";
import {
  membersTable,
  migrations,
  taskAssigneesTable,
  taskCompletionsTable,
  tasksTable,
} from "../../src/migrations/index.ts";
import { clientLayer, layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const isolatedDatabase = Effect.fnUntraced(function* (pg: string | undefined) {
  if (pg !== undefined) return yield* isolatedPostgresUrl(pg);

  const directory = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-task-recognition-"))),
    (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
  );

  return join(directory, "household.sqlite");
});

const idleScheduler = SyncScheduler.layer({
  concurrency: 2,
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
    it.effect("keeps recorded days when a westward move puts a completion ahead of today", () =>
      Effect.gen(function* () {
        const { members, tasks } = yield* client;
        const clock = yield* ServerTime;
        const east = { timeZone: "Asia/Tokyo" };
        const west = { timeZone: "America/Los_Angeles" };
        yield* members.create({ payload: member });
        const read = tasks.streaks({ query: west });

        const finish = Effect.fnUntraced(function* (id: string, instant: string) {
          yield* Ref.set(clock, Date.parse(instant));
          yield* tasks.create({ payload: { ...details, id } });
          yield* tasks.complete({
            query: east,
            payload: { ...target, taskId: id, status: "done" },
          });
        });

        yield* finish("first", "2026-11-01T15:15:00Z");
        assert.deepEqual(yield* read, {
          today: "2026-11-01",
          streaks: [{ memberId: member.id, current: 0, best: 1, todayQualified: false }],
        });
        yield* finish("second", "2026-11-02T15:15:00Z");
        assert.deepEqual(yield* read, {
          today: "2026-11-02",
          streaks: [{ memberId: member.id, current: 1, best: 2, todayQualified: true }],
        });
        yield* Ref.set(clock, Date.parse("2026-11-03T08:00:00Z"));
        assert.deepEqual(yield* read, {
          today: "2026-11-03",
          streaks: [{ memberId: member.id, current: 2, best: 2, todayQualified: true }],
        });
      }),
    );

    it.effect("reads streaks from distinct live personal completion days across DST and undo", () =>
      Effect.gen(function* () {
        const { members, tasks, taskRecognition } = yield* client;
        const clock = yield* ServerTime;
        const board = { timeZone: "America/Los_Angeles" };
        const query = { ...board, memberId: member.id };
        const read = tasks.streaks({ query });
        const at = (instant: string) => Ref.set(clock, Date.parse(instant));

        const finish = (taskId: string, status: "done" | "skipped" = "done") =>
          tasks.complete({ query: board, payload: { ...target, taskId, status } });

        const check = (today: string, current: number, best: number, todayQualified: boolean) =>
          Effect.map(read, (snapshot) =>
            assert.deepEqual(snapshot, {
              today,
              streaks: [{ memberId: member.id, current, best, todayQualified }],
            }),
          );

        assert.instanceOf(yield* read.pipe(Effect.flip), NotFound);
        const ada = yield* members.create({ payload: member });
        yield* members.create({ payload: { ...member, id: "sam", name: "Sam" } });

        for (const id of ["first", "second", "duplicate", "skipped"]) {
          yield* tasks.create({ payload: { ...details, id } });
        }

        yield* tasks.create({ payload: { ...details, id: "shared", completion: "any" } });

        yield* at("2026-03-08T07:55:00Z");
        yield* finish("first");
        yield* check("2026-03-07", 1, 1, true);

        yield* at("2026-03-09T06:55:00Z");
        yield* check("2026-03-08", 1, 1, false);
        yield* finish("second");
        yield* finish("duplicate");
        yield* check("2026-03-08", 2, 2, true);
        assert.isTrue(
          (yield* taskRecognition.list({ query: {} })).every((row) => row.starredAt === null),
        );

        yield* at("2026-03-09T07:00:00Z");
        yield* finish("skipped", "skipped");
        yield* finish("shared");
        yield* check("2026-03-09", 2, 2, false);
        const { streaks } = yield* tasks.streaks({ query: board });
        assert.deepEqual(streaks[1], {
          memberId: "sam",
          current: 0,
          best: 0,
          todayQualified: false,
        });
        assert.deepEqual((yield* tasks.streaks({ query: zone })).streaks, streaks);

        yield* tasks.undo({ query: { ...query, taskId: "second", occurrenceKey: "once" } });
        yield* check("2026-03-09", 2, 2, false);
        yield* tasks.undo({ query: { ...query, taskId: "duplicate", occurrenceKey: "once" } });
        yield* check("2026-03-09", 0, 1, false);
        yield* finish("second");
        yield* check("2026-03-09", 1, 1, true);
        yield* at("2026-03-11T07:00:00Z");
        yield* check("2026-03-11", 0, 1, false);

        yield* members.remove({ params: { memberId: ada.id }, query: { version: ada.version } });
        yield* members.create({ payload: { ...member, name: "New Ada" } });
        yield* check("2026-03-11", 0, 0, false);
      }),
    );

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

          const approval = {
            ...personal,
            completionVersion: candidate.completionVersion,
            recognitionVersion: candidate.recognitionVersion,
            starred: true,
          };

          const award = HttpClientRequest.put("/api/task-recognition");

          for (const payload of [
            personal,
            { ...approval, memberId: null },
            { ...approval, completionVersion: "bogus" },
            { ...approval, recognitionVersion: undefined },
            { ...approval, starred: "true" },
            { ...approval, starred: undefined },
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
            const error = yield* taskRecognition.set({ payload }).pipe(Effect.flip);
            assert.deepEqual(error, new Conflict({ id: payload.taskId }));
          }

          const response = yield* http.execute(
            award.pipe(HttpClientRequest.bodyJsonUnsafe(approval)),
          );

          assert.equal(response.status, 200);
          const updated = yield* list();
          const credited = updated.filter((item) => item.starredAt !== null);
          assert.lengthOf(credited, 1);
          assert.deepInclude(credited[0], {
            ...personal,
            completionVersion: candidate.completionVersion,
          });
          assert.notEqual(credited[0]?.recognitionVersion, candidate.recognitionVersion);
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
        const initialAward = taskRecognition.set({ payload: { ...first, starred: true } });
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
        assert.notEqual(second.recognitionVersion, first.recognitionVersion);
        assert.instanceOf(yield* initialAward.pipe(Effect.flip), Conflict);

        const secondAward = taskRecognition.set({ payload: { ...second, starred: true } });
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
      "serializes star updates and undo, and rejects stale updates through recognition revisions",
      () =>
        Effect.gen(function* () {
          const { changes: feed, members, tasks, taskRecognition } = yield* client;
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

          const stream = yield* feed.stream();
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
          const keepUnstarred = taskRecognition.set({ payload: { ...first, starred: false } });
          assert.deepEqual(yield* keepUnstarred, first);
          assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));

          const award = taskRecognition.set({ payload: { ...first, starred: true } });

          const [granted, retried] = yield* Effect.all([award, award], {
            concurrency: "unbounded",
          });

          assert.deepEqual(granted, retried);
          assert.isNotNull(granted.starredAt);
          assert.equal(granted.completionVersion, first.completionVersion);
          assert.notEqual(granted.recognitionVersion, first.recognitionVersion);
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* list, [granted]);

          assert.deepEqual(yield* award, granted);
          assert.instanceOf(yield* keepUnstarred.pipe(Effect.flip), Conflict);
          assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));

          const remove = taskRecognition.set({ payload: { ...granted, starred: false } });

          const [removed, removalRetry] = yield* Effect.all([remove, remove], {
            concurrency: "unbounded",
          });

          assert.deepEqual(removed, removalRetry);
          assert.isNull(removed.starredAt);
          assert.equal(removed.completionVersion, first.completionVersion);
          assert.notEqual(removed.recognitionVersion, granted.recognitionVersion);
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* list, [removed]);
          assert.deepEqual(yield* remove, removed);
          assert.instanceOf(yield* award.pipe(Effect.flip), Conflict);
          assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));

          const reAward = taskRecognition.set({ payload: { ...removed, starred: true } });
          const reGranted = yield* reAward;
          assert.isNotNull(reGranted.starredAt);
          assert.equal(reGranted.completionVersion, first.completionVersion);
          assert.notEqual(reGranted.recognitionVersion, removed.recognitionVersion);
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* reAward, reGranted);
          assert.instanceOf(yield* remove.pipe(Effect.flip), Conflict);
          assert.instanceOf(yield* award.pipe(Effect.flip), Conflict);
          assert.deepEqual(yield* list, [reGranted]);
          assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));

          yield* undo;
          assert.equal(yield* next, "changed");
          assert.deepEqual(yield* list, []);
          yield* complete;
          assert.equal(yield* next, "changed");
          const [second] = yield* list;
          assert.isDefined(second);

          const [racingAward] = yield* Effect.all(
            [
              taskRecognition.set({ payload: { ...second, starred: true } }).pipe(Effect.result),
              undo,
            ],
            { concurrency: "unbounded" },
          );

          if (Result.isFailure(racingAward)) assert.instanceOf(racingAward.failure, Conflict);
          else assert.isNotNull(racingAward.success.starredAt);
          assert.deepEqual(yield* list, []);
          yield* complete;
          assert.instanceOf(
            yield* taskRecognition.set({ payload: { ...second, starred: true } }).pipe(Effect.flip),
            Conflict,
          );
          assert.instanceOf(yield* remove.pipe(Effect.flip), Conflict);

          const [third] = yield* list;
          assert.isDefined(third);
          const finalAward = taskRecognition.set({ payload: { ...third, starred: true } });
          yield* finalAward;
          yield* tasks.remove({ params: { taskId: task.id }, query: { version: task.version } });
          assert.deepEqual(yield* list, []);
          assert.instanceOf(yield* finalAward.pipe(Effect.flip), NotFound);
        }),
    );

    it.effect("keeps credit and stays silent when undo conflicts with a later cycle", () =>
      Effect.gen(function* () {
        const { changes: feed, members, tasks, taskRecognition } = yield* client;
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
        const credit = yield* taskRecognition.set({ payload: { ...first, starred: true } });

        yield* Ref.set(now, Date.parse(`${secondDay}T09:00:00Z`));
        yield* tasks.complete({
          query: zone,
          payload: { ...target, occurrenceKey: secondDay, status: "done" },
        });
        const before = yield* list;
        assert.deepEqual(before[1], credit);

        const stream = yield* feed.stream();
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

    it.effect("keeps credit with the recorded member and allows removal after reassignment", () =>
      Effect.gen(function* () {
        const { members, tasks, taskRecognition } = yield* client;
        const ada = yield* members.create({ payload: member });
        const sam = yield* members.create({ payload: { id: "sam", name: "Sam", colour: "green" } });
        const task = yield* tasks.create({ payload: { ...details, id: target.taskId } });
        yield* tasks.complete({ query: zone, payload: { ...target, status: "done" } });

        const list = taskRecognition.list({ query: { memberId: ada.id } });
        const [candidate] = yield* list;
        assert.isDefined(candidate);
        const starred = yield* taskRecognition.set({ payload: { ...candidate, starred: true } });

        yield* tasks.update({
          params: { taskId: task.id },
          payload: { ...details, version: task.version, assignees: [sam.id] },
        });

        assert.deepEqual(yield* list, [starred]);
        assert.deepEqual(yield* taskRecognition.list({ query: { memberId: sam.id } }), []);
        const removed = yield* taskRecognition.set({ payload: { ...starred, starred: false } });
        assert.isNull(removed.starredAt);
        assert.equal(removed.memberId, ada.id);
        assert.equal(removed.completionVersion, starred.completionVersion);
        assert.deepEqual(yield* list, [removed]);
      }),
    );

    it.effect(
      "invalidates recognition on member deletion, including racing writes and ID reuse",
      () =>
        Effect.gen(function* () {
          const { members, tasks, taskRecognition } = yield* client;
          const ada = yield* members.create({ payload: member });
          const task = yield* tasks.create({ payload: { ...details, id: target.taskId } });
          const secondTask = yield* tasks.create({ payload: { ...details, id: "review-waiting" } });

          const thirdTask = yield* tasks.create({
            payload: { ...details, id: "completion-waiting" },
          });

          const complete = tasks.complete({ query: zone, payload: { ...target, status: "done" } });
          yield* complete;
          yield* tasks.complete({
            query: zone,
            payload: { ...target, status: "done", taskId: secondTask.id },
          });

          const list = taskRecognition.list({ query: {} });
          const [candidate, waiting] = yield* list;
          assert.isDefined(candidate);
          assert.isDefined(waiting);
          assert.equal(candidate.taskId, task.id);
          const award = taskRecognition.set({ payload: { ...candidate, starred: true } });
          const starred = yield* award;
          const remove = taskRecognition.set({ payload: { ...starred, starred: false } });
          const deletion = { params: { memberId: ada.id }, query: { version: ada.version } };

          const failedDeletion = yield* members
            .remove({ ...deletion, query: { version: "stale" } })
            .pipe(Effect.flip);

          assert.instanceOf(failedDeletion, Conflict);
          assert.deepEqual(yield* list, [starred, waiting]);

          const [racingAward, racingCompletion] = yield* Effect.all(
            [
              taskRecognition.set({ payload: { ...waiting, starred: true } }).pipe(Effect.result),
              tasks
                .complete({
                  query: zone,
                  payload: { ...target, status: "done", taskId: thirdTask.id },
                })
                .pipe(Effect.result),
              members.remove(deletion),
            ],
            { concurrency: "unbounded" },
          );

          if (Result.isFailure(racingAward)) assert.instanceOf(racingAward.failure, Conflict);
          else assert.isNotNull(racingAward.success.starredAt);

          if (Result.isFailure(racingCompletion))
            assert.instanceOf(racingCompletion.failure, UnknownTaskMember);

          assert.deepEqual(yield* list, []);
          assert.instanceOf(yield* award.pipe(Effect.flip), Conflict);
          const replacement = yield* members.create({ payload: { ...member, name: "New Ada" } });
          yield* tasks.update({
            params: { taskId: task.id },
            payload: { ...details, version: task.version, assignees: [replacement.id] },
          });

          const history = yield* tasks.occurrences({
            query: { ...zone, from: `${firstDay}T00:00:00Z`, to: `${secondDay}T00:00:00Z` },
          });

          expect(history.find((item) => item.taskId === task.id)?.slots).toEqual([
            {
              memberId: ada.id,
              completedBy: ada.id,
              status: "done",
              at: firstAt,
              slotVersion: expect.any(String),
            },
          ]);

          yield* complete;
          assert.deepEqual(yield* list, []);
          assert.instanceOf(yield* award.pipe(Effect.flip), Conflict);
          assert.instanceOf(yield* remove.pipe(Effect.flip), Conflict);

          yield* tasks.undo({
            query: {
              ...zone,
              taskId: task.id,
              occurrenceKey: target.occurrenceKey,
              memberId: replacement.id,
            },
          });
          yield* complete;
          const [fresh] = yield* list;
          assert.isDefined(fresh);
          assert.equal(fresh.completedAt, candidate.completedAt);
          assert.notEqual(fresh.completionVersion, candidate.completionVersion);
          assert.notEqual(fresh.recognitionVersion, candidate.recognitionVersion);
          assert.isNull(fresh.starredAt);
          assert.instanceOf(yield* award.pipe(Effect.flip), Conflict);
        }),
    );
  });

  it.live("only recognizes new completions across an upgrade and member ID reuse", () =>
    Effect.gen(function* () {
      const database = yield* isolatedDatabase(url);

      yield* seedBeforeRecognition.pipe(Effect.provide(clientLayer(database)));

      const { candidate, credited } = yield* Effect.gen(function* () {
        const { tasks, taskRecognition } = yield* client;
        const list = taskRecognition.list({ query: {} });

        const history = tasks.occurrences({
          query: { ...zone, from: `${firstDay}T00:00:00Z`, to: `${secondDay}T00:00:00Z` },
        });

        const done = {
          memberId: member.id,
          completedBy: member.id,
          status: "done",
          at: firstAt,
        } as const;

        const complete = tasks.complete({ query: zone, payload: { ...target, status: "done" } });

        assert.deepEqual(yield* list, []);
        expect((yield* history).find((item) => item.taskId === target.taskId)?.slots).toEqual([
          { ...done, slotVersion: expect.any(String) },
        ]);
        yield* Ref.set(yield* ServerTime, Date.parse(firstAt) + 60_000);
        yield* complete;
        expect((yield* history).find((item) => item.taskId === target.taskId)?.slots).toEqual([
          { ...done, slotVersion: expect.any(String) },
        ]);
        assert.deepEqual(yield* list, []);

        yield* tasks.undo({
          query: {
            ...zone,
            taskId: target.taskId,
            occurrenceKey: target.occurrenceKey,
            memberId: member.id,
          },
        });
        yield* complete;
        const [candidate] = yield* list;
        assert.isDefined(candidate);
        assert.deepInclude(candidate, {
          ...target,
          completedAt: `${firstDay}T09:01:00Z`,
          starredAt: null,
        });

        const credited = yield* taskRecognition.set({ payload: { ...candidate, starred: true } });

        return { candidate, credited };
      }).pipe(Effect.provide(server(database)));

      yield* Effect.gen(function* () {
        const { members, taskRecognition } = yield* client;
        assert.isNotNull(credited.starredAt);
        yield* members.create({ payload: { ...member, id: "orphan" } });
        assert.deepEqual(yield* taskRecognition.list({ query: {} }), [credited]);
        assert.deepEqual(
          yield* taskRecognition.set({ payload: { ...candidate, starred: true } }),
          credited,
        );

        yield* members.remove({
          params: { memberId: member.id },
          query: { version: "replacement" },
        });
        yield* members.create({ payload: { ...member, name: "Another Ada" } });
        assert.deepEqual(yield* taskRecognition.list({ query: {} }), []);
        assert.instanceOf(
          yield* taskRecognition
            .set({ payload: { ...candidate, starred: true } })
            .pipe(Effect.flip),
          Conflict,
        );

        const { tasks } = yield* client;
        yield* tasks.create({ payload: { ...details, id: "new-task" } });
        yield* tasks.complete({
          query: zone,
          payload: { ...target, taskId: "new-task", status: "done" },
        });
        const records = yield* taskRecognition.list({ query: {} });
        assert.lengthOf(records, 1);
        assert.deepInclude(records[0], {
          taskId: "new-task",
          memberId: member.id,
          starredAt: null,
        });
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
    { id: "old-orphan", slot: "orphan", status: "done", completion: "each" },
  ] as const;

  for (const { id, slot, status, completion } of cases) {
    yield* sql`INSERT INTO ${sql(tasksTable)} (id, data, version)
      VALUES (${id}, ${JSON.stringify({ ...stored, completion })}, 'initial')`;
    yield* sql`INSERT INTO ${sql(taskAssigneesTable)} (task_id, member_id, position)
      VALUES (${id}, ${member.id}, 0)`;
    yield* sql`INSERT INTO ${sql(taskCompletionsTable)} (
      task_id, occurrence_key, part_of_day, slot, completed_by, status, at, at_ms, local_day
    ) VALUES (${id}, 'once', '', ${slot}, ${slot || member.id}, ${status}, ${firstAt}, ${Date.parse(firstAt)}, ${firstDay})`;
  }

  yield* sql`DELETE FROM ${sql(membersTable)} WHERE id = ${member.id}`;
  yield* sql`INSERT INTO ${sql(membersTable)} (id, name, colour, version)
    VALUES (${member.id}, 'New Ada', ${member.colour}, 'replacement')`;
  yield* sql`INSERT INTO ${sql(taskAssigneesTable)} (task_id, member_id, position)
    VALUES (${target.taskId}, ${member.id}, 0)`;
});
