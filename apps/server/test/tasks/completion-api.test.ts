import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, layer } from "@effect/vitest";
import { DateValue } from "@fridgedoor/calendar/model";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { HouseholdTimeZoneMismatch } from "@fridgedoor/domain/household-time-zone";
import { Conflict } from "@fridgedoor/domain/shared";
import type { Change } from "@fridgedoor/domain/changes";
import {
  AfterCompletionSchedule,
  OnceSchedule,
  RepeatingSchedule,
  type TaskCompletionGuard,
  type TaskDetails,
  type VersionedTaskOccurrence,
  type VersionedTaskRoutineStep,
} from "@fridgedoor/domain/tasks";
import { Clock, Effect, Layer, Option, Queue, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { apiLayer } from "../../src/api.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const zone = { timeZone: "UTC" };

const now = Temporal.Instant.from("2026-12-12T10:00:00Z");

const today = now.toZonedDateTimeISO(zone.timeZone).toPlainDate();

const server = (url: string) =>
  Layer.unwrap(
    Effect.map(Clock.Clock, (live) => {
      const clock: Clock.Clock = {
        currentTimeMillisUnsafe: () => now.epochMilliseconds,
        currentTimeMillis: Effect.succeed(now.epochMilliseconds),
        currentTimeNanosUnsafe: () => now.epochNanoseconds,
        currentTimeNanos: Effect.succeed(now.epochNanoseconds),
        monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
        monotonicTimeNanos: live.monotonicTimeNanos,
        sleep: (duration) => live.sleep(duration),
      };

      return HttpRouter.serve(apiLayer(scheduler), {
        disableListenLog: true,
        disableLogger: true,
        middleware: Effect.provideService(Clock.Clock, clock),
      }).pipe(
        Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
        Layer.provideMerge(NodeHttpServer.layerTest),
      );
    }),
  );

const client = HttpApiClient.make(FridgedoorApi);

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

const observeRoutineStep = (
  { occurrence, slot }: VersionedTaskRoutineStep,
  actorVersion: string,
): TaskCompletionGuard => ({
  taskVersion: occurrence.taskVersion,
  slotVersion: slot.slotVersion,
  actorVersion,
  operationId: SecureRandom.uuidV4Unsafe(),
});

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", layer: server(":memory:") },
  ...(pg === undefined
    ? []
    : [{ dialect: "Postgres", layer: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), server)) }]),
])("Guarded completion HTTP on $dialect", ({ layer: testServer }) => {
  layer(testServer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect(
      "rejects stale board zones and preserves exact guarded completion and undo retries",
      () =>
        Effect.gen(function* () {
          const { tasks, householdTimeZone } = yield* client;
          yield* tasks.create({ payload: { ...shared, id: once.taskId, assignees: [] } });
          const pending = yield* readOccurrence(once.taskId);
          const payload = { ...once, partOfDay: null, status: "done" } as const;
          const complete = { query: { ...zone, guard: observe(pending, null) }, payload };

          yield* tasks.complete(complete);
          const done = yield* readOccurrence(once.taskId);
          const undo = { query: { ...zone, ...once, guard: observe(done, null) } };

          const configured = yield* householdTimeZone.update({
            payload: { version: 0, timeZone: "America/Los_Angeles" },
          });

          assert.deepEqual(yield* tasks.complete(complete), payload);
          assert.instanceOf(
            yield* tasks.complete({ query: zone, payload }).pipe(Effect.flip),
            HouseholdTimeZoneMismatch,
          );
          const rejected = yield* tasks.undo(undo).pipe(Effect.flip);
          assert.instanceOf(rejected, HouseholdTimeZoneMismatch);
          assert.deepEqual(yield* readOccurrence(once.taskId), done);

          const localUndo = { query: { ...undo.query, timeZone: "US/Pacific" } };
          yield* tasks.undo(localUndo);
          assert.equal((yield* readOccurrence(once.taskId)).slots[0]?.status, "pending");

          yield* householdTimeZone.update({ payload: { ...configured, timeZone: "Asia/Tokyo" } });
          yield* tasks.undo(localUndo);
          assert.instanceOf(
            yield* tasks.undo({ query: { ...once, ...zone } }).pipe(Effect.flip),
            HouseholdTimeZoneMismatch,
          );
        }),
    );

    it.effect("guards a routine step that returns to pending after Done and Undo", () =>
      Effect.gen(function* () {
        const { members, tasks } = yield* client;
        const ada = yield* members.create({ payload: adaDetails });
        const sam = yield* members.create({ payload: samDetails });
        const personal = { ...shared, completion: "each", assignees: [sam.id, ada.id] } as const;
        yield* tasks.create({ payload: { id: once.taskId, ...personal, partsOfDay: ["evening"] } });
        yield* tasks.create({ payload: { id: "mail", ...personal, position: 1 } });

        const read = tasks.routine({
          query: { ...zone, day: today.toString(), memberId: ada.id },
        });

        const assertMatchesBoard = Effect.fnUntraced(function* (step: VersionedTaskRoutineStep) {
          const onBoard = yield* readOccurrence(
            step.occurrence.taskId,
            step.occurrence.occurrenceKey,
          );

          assert.equal(step.occurrence.id, onBoard.id);
          assert.equal(step.occurrence.taskVersion, onBoard.taskVersion);
          assert.deepEqual(
            step.slot,
            onBoard.slots.find(({ memberId }) => memberId === ada.id),
          );
        });

        const initial = yield* read;
        const { current, next } = initial;
        assert.isNotNull(current);
        assert.isNotNull(next);
        assert.deepEqual(initial.steps, [current, next]);
        assert.equal(current.occurrence.taskId, once.taskId);
        assert.deepInclude(current.slot, { memberId: ada.id, status: "pending", at: null });
        yield* assertMatchesBoard(current);
        yield* assertMatchesBoard(next);

        const stale = observeRoutineStep(current, ada.version);
        const writeQuery = { ...zone, expectedPersonalSlot: ada.id };
        const target = { ...once, memberId: ada.id, partOfDay: "evening" } as const;

        const finish = (guard: TaskCompletionGuard) =>
          tasks.complete({
            query: { ...writeQuery, guard },
            payload: { ...target, status: "done" },
            responseMode: "response-only",
          });

        assert.equal((yield* finish(observeRoutineStep(current, ada.version))).status, 200);

        const completed = yield* read;
        const [done] = completed.steps;
        assert.isDefined(done);
        assert.equal(done.occurrence.id, current.occurrence.id);
        assert.deepInclude(done.slot, { status: "done", completedBy: ada.id });
        assert.isNotNull(done.slot.at);
        assert.notEqual(done.slot.slotVersion, stale.slotVersion);
        assert.deepEqual(completed.current, next);
        assert.isNull(completed.next);
        yield* assertMatchesBoard(done);

        const undone = yield* tasks.undo({
          query: { ...writeQuery, ...target, guard: observeRoutineStep(done, ada.version) },
          responseMode: "response-only",
        });

        assert.equal(undone.status, 204);

        const restored = yield* read;
        const pending = restored.current;
        assert.isNotNull(pending);
        assert.deepEqual(restored.steps, [pending, next]);
        assert.deepEqual(pending.occurrence, current.occurrence);
        assert.deepInclude(pending.slot, { memberId: ada.id, status: "pending", at: null });
        assert.notEqual(pending.slot.slotVersion, stale.slotVersion);
        assert.notEqual(pending.slot.slotVersion, done.slot.slotVersion);
        yield* assertMatchesBoard(pending);

        assert.equal((yield* finish(stale)).status, 409);
        assert.deepEqual(yield* read, restored);
        assert.equal((yield* finish(observeRoutineStep(pending, ada.version))).status, 200);
        assert.equal((yield* read).steps[0]?.slot.status, "done");
      }),
    );

    it.effect("rejects a routine guard after the task definition changes", () =>
      Effect.gen(function* () {
        const { members, tasks } = yield* client;
        const ada = yield* members.create({ payload: adaDetails });
        const details = { ...shared, completion: "each" } as const;
        const task = yield* tasks.create({ payload: { id: once.taskId, ...details } });

        const read = tasks.routine({
          query: { ...zone, day: today.toString(), memberId: ada.id },
        });

        const { current: displayed } = yield* read;
        assert.isNotNull(displayed);
        const stale = observeRoutineStep(displayed, ada.version);
        const title = "Water the herbs";
        yield* tasks.update({
          params: { taskId: task.id },
          payload: { ...details, title, version: task.version },
        });

        const { current: fresh } = yield* read;
        assert.isNotNull(fresh);
        assert.deepInclude(fresh.occurrence, { id: displayed.occurrence.id, title });
        assert.notEqual(fresh.occurrence.taskVersion, stale.taskVersion);
        assert.deepEqual(fresh.slot, displayed.slot);
        assert.equal(fresh.occurrence.taskVersion, (yield* readOccurrence(task.id)).taskVersion);

        const skip = (guard: TaskCompletionGuard) =>
          tasks.complete({
            query: { ...zone, expectedPersonalSlot: ada.id, guard },
            payload: { ...once, memberId: ada.id, partOfDay: null, status: "skipped" },
            responseMode: "response-only",
          });

        assert.equal((yield* skip(stale)).status, 409);
        assert.deepEqual((yield* read).current, fresh);
        assert.equal((yield* skip(observeRoutineStep(fresh, ada.version))).status, 200);
        assert.equal((yield* read).steps[0]?.slot.status, "skipped");
      }),
    );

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

    for (const actor of [adaDetails, samDetails]) {
      it.effect(
        `rejects Ada’s obsolete shared Undo after ${actor.name} re-completes the task`,
        () =>
          Effect.gen(function* () {
            const { members, tasks } = yield* client;
            const ada = yield* members.create({ payload: adaDetails });
            yield* members.create({ payload: samDetails });
            yield* tasks.create({
              payload: { id: once.taskId, ...shared, assignees: [adaDetails.id, samDetails.id] },
            });

            const complete = (memberId: string) =>
              tasks.complete({
                query: zone,
                payload: { ...once, partOfDay: null, memberId, status: "done" },
              });

            const undo = { ...zone, ...once, memberId: ada.id };
            yield* complete(ada.id);
            const original = yield* readOccurrence(once.taskId);
            const staleGuard = observe(original, ada.version);

            yield* tasks.undo({ query: undo });
            yield* complete(actor.id);
            const replacement = yield* readOccurrence(once.taskId);
            assert.deepInclude(replacement.slots[0], {
              memberId: null,
              status: "done",
              completedBy: actor.id,
            });

            const freshGuard = observe(replacement, ada.version);
            assert.equal(freshGuard.taskVersion, staleGuard.taskVersion);
            assert.notEqual(freshGuard.slotVersion, staleGuard.slotVersion);
            assert.notEqual(freshGuard.operationId, staleGuard.operationId);

            const stale = yield* tasks.undo({
              query: { ...undo, guard: staleGuard },
              responseMode: "response-only",
            });

            assert.equal(stale.status, 409);
            assert.deepEqual(yield* readOccurrence(once.taskId), replacement);

            const fresh = yield* tasks.undo({
              query: { ...undo, guard: freshGuard },
              responseMode: "response-only",
            });

            assert.equal(fresh.status, 204);
            const pending = yield* readOccurrence(once.taskId);
            assert.deepInclude(pending.slots[0], { status: "pending", completedBy: null });
          }),
      );
    }

    it.effect(
      "serializes competing writers, preserves stars and emits no changes for stale writes or replays",
      () =>
        Effect.gen(function* () {
          const { changes: feed, members, tasks, taskRecognition } = yield* client;
          const ada = yield* members.create({ payload: adaDetails });
          yield* tasks.create({ payload: { id: once.taskId, ...shared, completion: "each" } });

          const progression = yield* feed.stream();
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

    it.effect("rejects malformed targets only after checking the task revision", () =>
      Effect.gen(function* () {
        const { tasks, members } = yield* client;
        const ada = yield* members.create({ payload: adaDetails });
        const sam = yield* members.create({ payload: samDetails });
        const personal = { ...shared, completion: "each" } as const;
        const task = yield* tasks.create({ payload: { id: once.taskId, ...personal } });
        const before = yield* readOccurrence(task.id);
        const guard = observe(before, ada.version, ada.id);
        const target = { ...once, memberId: ada.id, partOfDay: null } as const;

        for (const invalid of [
          { ...once, memberId: ada.id, partOfDay: "morning" },
          { ...once, memberId: sam.id },
          once,
          { ...once, memberId: ada.id, occurrenceKey: "never" },
        ] as const) {
          const put = yield* tasks.complete({
            query: { ...zone, guard },
            payload: { memberId: null, partOfDay: null, ...invalid, status: "done" },
            responseMode: "response-only",
          });

          const del = yield* tasks.undo({
            query: { ...zone, guard, ...invalid },
            responseMode: "response-only",
          });

          assert.equal(put.status, 400);
          assert.equal(del.status, 400);
        }

        assert.deepEqual(yield* readOccurrence(task.id), before);
        yield* tasks.update({
          params: { taskId: task.id },
          payload: {
            ...personal,
            version: task.version,
            partsOfDay: ["morning"],
            assignees: [sam.id],
          },
        });
        const current = yield* readOccurrence(task.id);

        const stale = yield* tasks.complete({
          query: { ...zone, guard },
          payload: { ...target, status: "done" },
          responseMode: "response-only",
        });

        const undo = yield* tasks.undo({
          query: { ...zone, ...once, guard, memberId: ada.id },
          responseMode: "response-only",
        });

        assert.equal(stale.status, 409);
        assert.equal(undo.status, 409);
        assert.deepEqual(yield* readOccurrence(task.id), current);
      }),
    );

    it.effect("keeps an early one-off on its calendar date with the actual undo revision", () =>
      Effect.gen(function* () {
        const { tasks } = yield* client;
        const day = today.add({ days: 1 }).toString();
        const query = { ...occurrenceRange, from: day + "T00:00Z" };
        yield* tasks.create({
          payload: {
            ...shared,
            id: once.taskId,
            assignees: [],
            schedule: OnceSchedule.make({ due: DateValue.make({ value: day }) }),
          },
        });
        const calendar = tasks.occurrences({ query: { ...query, projection: "calendar" } });
        const [pending] = yield* calendar;
        assert.isDefined(pending);
        yield* tasks.complete({
          query: { ...zone, guard: observe(pending, null) },
          payload: { ...once, partOfDay: null, status: "done" },
        });
        assert.deepEqual(yield* tasks.occurrences({ query }), []);
        const [done] = yield* calendar;
        assert.isDefined(done);
        assert.equal(done.day, day);
        assert.equal(done.slots[0]?.status, "done");
        yield* tasks.undo({ query: { ...zone, ...once, guard: observe(done, null) } });
        assert.equal((yield* calendar)[0]?.slots[0]?.status, "pending");
      }),
    );

    it.effect(
      "reads every slot of an older cycle by due key and guards undo against newer activity",
      () =>
        Effect.gen(function* () {
          const { tasks, members } = yield* client;
          const ada = yield* members.create({ payload: adaDetails });
          const sam = yield* members.create({ payload: samDetails });
          const start = today.add({ days: 1 }).toString();
          const next = today.add({ days: 2 }).toString();
          const taskId = "bins";
          yield* tasks.create({
            payload: {
              ...shared,
              id: taskId,
              assignees: [ada.id, sam.id],
              completion: "each",
              schedule: AfterCompletionSchedule.make({ start, everyDays: 1 }),
            },
          });

          const query = {
            ...zone,
            projection: "calendar",
            from: start + "T00:00Z",
            to: next + "T00:00Z",
          } as const;

          const finish = (occurrenceKey: string, memberId: string) =>
            tasks.complete({
              query: zone,
              payload: { taskId, occurrenceKey, partOfDay: null, memberId, status: "done" },
            });

          yield* finish(start, ada.id);
          yield* finish(start, sam.id);
          yield* finish(next, sam.id);
          const [early] = yield* tasks.occurrences({ query });
          assert.isDefined(early);
          assert.deepEqual(
            early.slots.map((slot) => [slot.memberId, slot.status]),
            [
              [ada.id, "done"],
              [sam.id, "done"],
            ],
          );
          const [filtered] = yield* tasks.occurrences({ query: { ...query, members: [ada.id] } });
          assert.isDefined(filtered);
          assert.deepEqual(filtered.slots, early.slots.slice(0, 1));

          const undo = tasks.undo({
            query: {
              ...zone,
              taskId,
              memberId: ada.id,
              occurrenceKey: start,
              guard: observe(filtered, ada.version, ada.id),
            },
          });

          assert.instanceOf(yield* undo.pipe(Effect.flip), Conflict);
          assert.deepEqual(yield* tasks.occurrences({ query }), [early]);
        }),
    );

    it.effect("replays the final slot across cycle advancement and guards reverse-order undo", () =>
      Effect.gen(function* () {
        const { tasks, members } = yield* client;
        const ada = yield* members.create({ payload: adaDetails });
        const sam = yield* members.create({ payload: samDetails });
        const taskId = "cycle";
        const first = today.toString();
        const second = today.add({ days: 1 }).toString();
        yield* tasks.create({
          payload: {
            ...shared,
            id: taskId,
            completion: "each",
            assignees: [ada.id, sam.id],
            schedule: AfterCompletionSchedule.make({ start: first, everyDays: 1 }),
          },
        });
        const read = tasks.occurrences({ query: occurrenceRange });

        const action = (row: VersionedTaskOccurrence, member: typeof ada) => {
          const guard = observe(row, member.version, member.id);
          const target = { taskId, occurrenceKey: row.occurrenceKey, memberId: member.id };

          return {
            complete: tasks.complete({
              query: { ...zone, guard },
              payload: { ...target, partOfDay: null, status: "done" },
              responseMode: "response-only",
            }),
            undo: tasks.undo({
              query: { ...zone, ...target, guard },
              responseMode: "response-only",
            }),
          };
        };

        const initial = yield* readOccurrence(taskId, first);
        const malformed = action({ ...initial, occurrenceKey: "2026-02-30" }, ada);

        assert.equal((yield* malformed.complete).status, 400);
        assert.equal((yield* malformed.undo).status, 400);

        const finish = action(initial, sam).complete;
        assert.equal((yield* action(initial, ada).complete).status, 200);
        assert.equal((yield* finish).status, 200);
        const advanced = yield* read;
        assert.deepEqual(
          advanced.map((row) => row.occurrenceKey),
          [first, second],
        );
        assert.equal((yield* finish).status, 200);
        assert.deepEqual(yield* read, advanced);

        const undoFirst = action(yield* readOccurrence(taskId, first), sam).undo;
        const next = yield* readOccurrence(taskId, second);
        const staleNext = action(next, sam).complete;
        assert.equal((yield* action(next, ada).complete).status, 200);
        const later = yield* read;
        assert.equal((yield* undoFirst).status, 409);
        assert.equal((yield* finish).status, 200);
        assert.deepEqual(yield* read, later);

        assert.equal((yield* action(yield* readOccurrence(taskId, second), ada).undo).status, 204);
        assert.equal((yield* undoFirst).status, 204);
        const restored = yield* read;
        assert.deepEqual(
          restored.map((row) => row.occurrenceKey),
          [first],
        );
        assert.equal((yield* finish).status, 409);
        assert.equal((yield* staleNext).status, 409);
        assert.deepEqual(yield* read, restored);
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
