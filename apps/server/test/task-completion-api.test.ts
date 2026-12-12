import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, layer } from "@effect/vitest";
import { DateValue } from "@fridgedoor/calendar/model";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict, type Change } from "@fridgedoor/domain/calendar";
import {
  OnceSchedule,
  RepeatingSchedule,
  type TaskCompletionGuard,
  type TaskDetails,
  type VersionedTaskOccurrence,
} from "@fridgedoor/domain/tasks";
import { Effect, Layer, Option, Queue, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { apiLayer } from "../src/api.ts";
import { layerUrl } from "../src/node/database.ts";
import { IcsFeedPolicyLive } from "../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../src/sync-scheduler.ts";
import { isolatedPostgresUrl } from "./isolated-postgres.ts";

const scheduler = SyncScheduler.layer({ start: () => Effect.void, reschedule: () => Effect.void });

const server = (url: string) =>
  HttpRouter.serve(apiLayer(scheduler), { disableListenLog: true, disableLogger: true }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

const client = HttpApiClient.make(FridgedoorApi);

const zone = { timeZone: "UTC" };

const today = Temporal.Now.plainDateISO("UTC");

const occurrenceRange = {
  ...zone,
  from: today.subtract({ days: 1 }).toZonedDateTime("UTC").toInstant().toString(),
  to: today.add({ days: 2 }).toZonedDateTime("UTC").toInstant().toString(),
};

const adaDetails = { id: "ada", name: "Ada", colour: "blue" };

const samDetails = { id: "sam", name: "Sam", colour: "green" };

const shared = {
  title: "Water the plants",
  assignees: ["ada"],
  partsOfDay: [],
  completion: "any",
  schedule: OnceSchedule.make({}),
  position: 0,
} satisfies TaskDetails;

const once = { taskId: "plants", occurrenceKey: "once" };

const readOccurrence = Effect.fnUntraced(function* (taskId: string, occurrenceKey?: string) {
  const { tasks } = yield* client;
  const rows = yield* tasks.occurrences({ query: occurrenceRange });

  const occurrence = rows.find(
    (row) =>
      row.taskId === taskId && (occurrenceKey === undefined || row.occurrenceKey === occurrenceKey),
  );

  assert.isDefined(occurrence);

  return occurrence;
});

const observe = (
  occurrence: VersionedTaskOccurrence,
  actorVersion: string | null,
  slotMemberId: string | null = null,
): TaskCompletionGuard => {
  const slot = occurrence.slots.find(({ memberId }) => memberId === slotMemberId);
  assert.isDefined(slot);

  return {
    taskVersion: occurrence.taskVersion,
    slotVersion: slot.slotVersion,
    actorVersion,
    operationId: SecureRandom.uuidV4Unsafe(),
  };
};

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", layer: server(":memory:") },
  ...(pg === undefined
    ? []
    : [{ dialect: "Postgres", layer: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), server)) }]),
])("Guarded completion HTTP on $dialect", ({ layer: testServer }) => {
  layer(testServer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("blocks delayed shared Skip and Undo while the board holds an old snapshot", () =>
      Effect.gen(function* () {
        const { members, tasks } = yield* client;
        const ada = yield* members.create({ payload: adaDetails });
        const sam = yield* members.create({ payload: samDetails });
        yield* tasks.create({ payload: { id: once.taskId, ...shared } });

        const pending = yield* readOccurrence(once.taskId);
        assert.deepInclude(pending.slots[0], { memberId: null, status: "pending" });

        const adaSkip = tasks.complete({
          query: { ...zone, guard: observe(pending, ada.version) },
          payload: { ...once, partOfDay: null, memberId: ada.id, status: "skipped" },
        });

        const samDone = tasks.complete({
          query: { ...zone, guard: observe(pending, sam.version) },
          payload: { ...once, partOfDay: null, memberId: sam.id, status: "done" },
        });

        yield* samDone;
        const samCredit = yield* readOccurrence(once.taskId);
        assert.deepInclude(samCredit.slots[0], {
          memberId: null,
          status: "done",
          completedBy: sam.id,
        });

        const samUndo = tasks.undo({
          query: { ...zone, ...once, memberId: sam.id, guard: observe(samCredit, sam.version) },
        });

        const adaDone = tasks.complete({
          query: { ...zone, guard: observe(samCredit, ada.version) },
          payload: { ...once, partOfDay: null, memberId: ada.id, status: "done" },
        });

        yield* adaDone;

        const [skipError, undoError] = yield* Effect.all(
          [adaSkip.pipe(Effect.flip), samUndo.pipe(Effect.flip)],
          { concurrency: "unbounded" },
        );

        assert.deepEqual(skipError, new Conflict({ id: once.taskId }));
        assert.deepEqual(undoError, skipError);
        assert.deepEqual(yield* samDone.pipe(Effect.flip), skipError);

        const adaCredit = yield* readOccurrence(once.taskId);
        assert.deepInclude(adaCredit.slots[0], {
          memberId: null,
          status: "done",
          completedBy: ada.id,
        });
        assert.notEqual(adaCredit.slots[0]?.slotVersion, samCredit.slots[0]?.slotVersion);
        yield* adaDone;
        assert.deepEqual(yield* readOccurrence(once.taskId), adaCredit);

        const adaUndo = tasks.undo({
          query: { ...zone, ...once, memberId: ada.id, guard: observe(adaCredit, ada.version) },
          responseMode: "response-only",
        });

        assert.equal((yield* adaUndo).status, 204);
        const pendingAgain = yield* readOccurrence(once.taskId);
        assert.deepInclude(pendingAgain.slots[0], { status: "pending", completedBy: null });
        assert.notEqual(pendingAgain.slots[0]?.slotVersion, pending.slots[0]?.slotVersion);
        assert.equal((yield* adaUndo).status, 204);
        assert.deepEqual(yield* readOccurrence(once.taskId), pendingAgain);

        yield* tasks.complete({
          query: zone,
          payload: { ...once, partOfDay: null, memberId: ada.id, status: "done" },
        });
        const adaCreditedAgain = yield* readOccurrence(once.taskId);
        assert.deepInclude(adaCreditedAgain.slots[0], { status: "done", completedBy: ada.id });
        assert.notEqual(adaCreditedAgain.slots[0]?.slotVersion, adaCredit.slots[0]?.slotVersion);

        const staleSameActorUndo = tasks.undo({
          query: { ...zone, ...once, memberId: ada.id, guard: observe(adaCredit, ada.version) },
        });

        assert.deepEqual(yield* staleSameActorUndo.pipe(Effect.flip), skipError);
        assert.equal((yield* adaUndo).status, 409);
        assert.deepEqual(yield* readOccurrence(once.taskId), adaCreditedAgain);
      }),
    );

    it.effect(
      "serializes competing writers, preserves stars and emits no changes for stale writes or replays",
      () =>
        Effect.gen(function* () {
          const { events, members, tasks, taskRecognition } = yield* client;
          const ada = yield* members.create({ payload: adaDetails });
          yield* tasks.create({ payload: { id: once.taskId, ...shared, completion: "each" } });

          const progression = yield* events.changes();
          const queue = yield* Queue.unbounded<typeof Change.Type>();
          const next = Queue.take(queue);
          yield* Stream.runForEach(progression, (change) => Queue.offer(queue, change)).pipe(
            Effect.forkScoped,
          );
          assert.equal(yield* next, "ready");

          const pending = yield* readOccurrence(once.taskId);
          const payload = { ...once, partOfDay: null, memberId: ada.id, status: "done" } as const;
          const guard = observe(pending, ada.version, ada.id);

          const finish = (guard: TaskCompletionGuard) =>
            tasks.complete({
              query: { ...zone, expectedPersonalSlot: ada.id, guard },
              payload,
              responseMode: "response-only",
            });

          const competing = { ...guard, operationId: SecureRandom.uuidV4Unsafe() };

          const [first, second, retry] = yield* Effect.all(
            [finish(guard), finish(competing), finish(guard)],
            { concurrency: "unbounded" },
          );

          assert.include([200, 409], first.status);
          assert.equal(first.status, retry.status);
          assert.notEqual(first.status, second.status);
          const winning = first.status === 200 ? guard : competing;
          const obsolete = first.status === 200 ? competing : guard;
          assert.equal(yield* next, "changed");

          const [credit] = yield* taskRecognition.list({ query: {} });
          assert.isDefined(credit);
          const starred = yield* taskRecognition.set({ payload: { ...credit, starred: true } });
          assert.isNotNull(starred.starredAt);
          assert.equal(yield* next, "changed");

          const staleSkip = tasks.complete({
            query: { ...zone, guard: obsolete },
            payload: { ...payload, status: "skipped" },
          });

          assert.deepEqual(yield* staleSkip.pipe(Effect.flip), new Conflict({ id: once.taskId }));
          assert.equal((yield* finish(winning)).status, 200);
          assert.deepEqual(yield* taskRecognition.list({ query: {} }), [starred]);
          assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));

          const done = yield* readOccurrence(once.taskId);
          const oldUndo = observe(done, ada.version, ada.id);
          const routine = { ...zone, ...once, memberId: ada.id, expectedPersonalSlot: ada.id };
          yield* tasks.undo({ query: routine });
          assert.equal(yield* next, "changed");

          assert.equal((yield* finish(winning)).status, 409);
          const pendingAgain = yield* readOccurrence(once.taskId);
          assert.notEqual(pendingAgain.slots[0]?.slotVersion, pending.slots[0]?.slotVersion);

          const abaSkip = tasks.complete({
            query: { ...zone, guard: obsolete },
            payload: { ...payload, status: "skipped" },
          });

          assert.deepEqual(yield* abaSkip.pipe(Effect.flip), new Conflict({ id: once.taskId }));

          yield* tasks.complete({ query: routine, payload });
          assert.equal(yield* next, "changed");
          const [newCredit] = yield* taskRecognition.list({ query: {} });
          assert.isDefined(newCredit);
          assert.notEqual(newCredit.completionVersion, credit.completionVersion);
          const newStar = yield* taskRecognition.set({ payload: { ...newCredit, starred: true } });
          assert.equal(yield* next, "changed");

          const staleUndo = tasks.undo({ query: { ...routine, guard: oldUndo } });
          assert.deepEqual(yield* staleUndo.pipe(Effect.flip), new Conflict({ id: once.taskId }));
          assert.deepEqual(yield* taskRecognition.list({ query: {} }), [newStar]);
          assert.isTrue(Option.isNone(yield* next.pipe(Effect.timeoutOption("150 millis"))));
        }),
    );

    it.effect("requires a complete guard bound to the actor and current task definition", () =>
      Effect.gen(function* () {
        const { members, tasks } = yield* client;
        const http = yield* HttpClient.HttpClient;
        const ada = yield* members.create({ payload: adaDetails });
        const sam = yield* members.create({ payload: samDetails });
        const original = yield* tasks.create({ payload: { id: once.taskId, ...shared } });
        const occurrence = yield* readOccurrence(once.taskId);
        const guard = observe(occurrence, sam.version);
        const payload = { ...once, partOfDay: null, memberId: sam.id, status: "done" } as const;

        const put = HttpClientRequest.put("/api/task-completions").pipe(
          HttpClientRequest.setUrlParams(zone),
          HttpClientRequest.bodyJsonUnsafe(payload),
        );

        const del = HttpClientRequest.delete("/api/task-completions").pipe(
          HttpClientRequest.setUrlParams({ ...zone, ...once, memberId: sam.id }),
        );

        for (const invalid of [
          "",
          "{",
          "null",
          "{}",
          JSON.stringify({ ...guard, actorVersion: undefined }),
          JSON.stringify({ ...guard, operationId: "bad" }),
        ]) {
          for (const request of [put, del]) {
            const reply = yield* http.execute(
              request.pipe(HttpClientRequest.setUrlParam("guard", invalid)),
            );

            assert.equal(reply.status, 400);
          }
        }

        assert.deepEqual(yield* readOccurrence(once.taskId), occurrence);

        const wrongRoutine = { ...zone, expectedPersonalSlot: sam.id, guard };
        assert.deepEqual(
          yield* tasks.complete({ query: wrongRoutine, payload }).pipe(Effect.flip),
          new Conflict({ id: once.taskId }),
        );
        assert.deepEqual(
          yield* tasks
            .undo({ query: { ...wrongRoutine, ...once, memberId: sam.id } })
            .pipe(Effect.flip),
          new Conflict({ id: once.taskId }),
        );

        const assertStale = Effect.fnUntraced(function* (guard: TaskCompletionGuard) {
          for (const request of [put, del]) {
            const reply = yield* http.execute(
              request.pipe(HttpClientRequest.setUrlParam("guard", JSON.stringify(guard))),
            );

            assert.equal(reply.status, 409);
            const conflict = yield* Schema.decodeUnknownEffect(Conflict)(yield* reply.json);
            assert.deepEqual(conflict, new Conflict({ id: once.taskId }));
          }
        });

        yield* assertStale({ ...guard, actorVersion: null });

        const changedSam = yield* members.update({
          params: { memberId: sam.id },
          payload: { ...samDetails, name: "Samuel", version: sam.version },
        });

        yield* assertStale(guard);

        const guarded = observe(yield* readOccurrence(once.taskId), changedSam.version);
        yield* members.remove({
          params: { memberId: sam.id },
          query: { version: changedSam.version },
        });
        yield* assertStale(guarded);
        const reusedSam = yield* members.create({ payload: samDetails });
        yield* assertStale(guarded);

        const beforeRemoval = observe(yield* readOccurrence(once.taskId), reusedSam.version);
        yield* members.remove({ params: { memberId: ada.id }, query: { version: ada.version } });
        yield* assertStale(beforeRemoval);

        const beforeReassign = observe(yield* readOccurrence(once.taskId), reusedSam.version);

        const reassigned = yield* tasks.update({
          params: { taskId: once.taskId },
          payload: {
            ...shared,
            assignees: [reusedSam.id],
            completion: "each",
            version: original.version,
          },
        });

        yield* assertStale(beforeReassign);

        const beforeDelete = observe(
          yield* readOccurrence(once.taskId),
          reusedSam.version,
          reusedSam.id,
        );

        yield* tasks.remove({
          params: { taskId: once.taskId },
          query: { version: reassigned.version },
        });
        yield* assertStale(beforeDelete);
        yield* tasks.create({
          payload: { id: once.taskId, ...shared, assignees: [reusedSam.id], completion: "each" },
        });
        yield* assertStale(beforeDelete);
        assert.deepInclude((yield* readOccurrence(once.taskId)).slots[0], { status: "pending" });
      }),
    );

    it.effect("scopes the revision and retry to one recurring slot", () =>
      Effect.gen(function* () {
        const { tasks } = yield* client;
        const yesterday = today.subtract({ days: 1 }).toString();
        yield* tasks.create({
          payload: {
            id: once.taskId,
            ...shared,
            assignees: [],
            schedule: RepeatingSchedule.make({
              start: DateValue.make({ value: yesterday }),
              rrule: { freq: "DAILY", count: 2 },
            }),
          },
        });

        const [first, second] = yield* tasks.occurrences({ query: occurrenceRange });
        assert.isDefined(first);
        assert.isDefined(second);
        const firstTarget = { taskId: first.taskId, occurrenceKey: first.occurrenceKey };
        const secondTarget = { taskId: second.taskId, occurrenceKey: second.occurrenceKey };
        const initial = observe(first, null);

        const put = (guard: TaskCompletionGuard, target = firstTarget) =>
          tasks.complete({
            query: { ...zone, guard },
            payload: { ...target, partOfDay: null, status: "done" },
          });

        assert.deepEqual(
          yield* put(initial, secondTarget).pipe(Effect.flip),
          new Conflict({ id: once.taskId }),
        );
        yield* put(initial);
        const done = yield* readOccurrence(first.taskId, first.occurrenceKey);
        assert.deepEqual(yield* readOccurrence(second.taskId, second.occurrenceKey), second);

        const changedRequest = tasks.complete({
          query: { timeZone: "America/Los_Angeles", guard: initial },
          payload: { ...firstTarget, partOfDay: null, status: "done" },
        });

        assert.deepEqual(
          yield* changedRequest.pipe(Effect.flip),
          new Conflict({ id: once.taskId }),
        );
        yield* put(initial);

        const undo = tasks.undo({ query: { ...zone, ...firstTarget, guard: observe(done, null) } });
        yield* undo;
        yield* undo;
        assert.deepEqual(yield* put(initial).pipe(Effect.flip), new Conflict({ id: once.taskId }));
        assert.notEqual(
          (yield* readOccurrence(first.taskId, first.occurrenceKey)).slots[0]?.slotVersion,
          initial.slotVersion,
        );
        yield* put(observe(second, null), secondTarget);
      }),
    );
  });
});
