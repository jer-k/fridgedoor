import { assert, describe, layer } from "@effect/vitest";
import { Conflict } from "@fridgedoor/domain/shared";
import { Clock, Effect, Result } from "effect";
import { SecureRandom } from "effect/crypto";
import { rewardTransaction } from "../../src/rewards/write.ts";
import {
  setTime,
  completionDatabases,
  completionFixture,
  localTime,
  modelDate,
  timeZone,
} from "./task-completions-fixture.ts";
import { TaskStore } from "../../src/tasks/store.ts";
import { AllowancesStore } from "../../src/allowances/store.ts";
import { MemberStore } from "../../src/members/store.ts";

const rejectsWithoutChanges = Effect.fnUntraced(function* (
  fixture: Effect.Success<ReturnType<typeof completionFixture>>,
  write: ReturnType<Effect.Success<ReturnType<typeof completionFixture>>["write"]>,
) {
  const before = yield* fixture.snapshot;
  const result = yield* write.pipe(Effect.result);
  assert.deepEqual(yield* fixture.snapshot, before);
  assert.isTrue(Result.isFailure(result));

  if (Result.isFailure(result))
    assert.deepEqual(result.failure, new Conflict({ id: fixture.task.id }));
});

describe.each(completionDatabases)("Completion counterexamples on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect(
      "a racing writer and a lost response never create a second revision, credit or star",
      () =>
        Effect.gen(function* () {
          yield* setTime(localTime(0));
          const fixture = yield* completionFixture("personal");
          const tasks = yield* TaskStore;
          const target = fixture.target();
          const first = yield* fixture.observe(target);
          const other = yield* fixture.observe(target);

          const done = (guard: typeof first) =>
            tasks.complete({ ...target, status: "done" }, timeZone, undefined, guard);

          const [mine, peer, retry] = yield* Effect.all(
            [
              Effect.result(done(first)),
              Effect.result(done(other)),
              Effect.result(done(first)),
            ] as const,
            { concurrency: "unbounded" },
          );

          assert.equal(mine._tag, retry._tag);
          assert.notEqual(mine._tag, peer._tag);
          const winner = Result.isSuccess(mine) ? first : other;
          const loser = winner === first ? other : first;

          const committed = yield* fixture.snapshot;
          assert.lengthOf(committed.completions, 1);
          assert.lengthOf(committed.credit, 1);
          assert.equal(committed.revisions[0]?.operation_id, winner.operationId);
          assert.equal(committed.changes, 1);

          const [credit] = yield* tasks.listRecognition({ taskId: target.taskId });
          assert.isDefined(credit);
          yield* tasks.setRecognition({ ...credit, starred: true });

          const starred = yield* fixture.snapshot;
          assert.isNotNull(starred.credit[0]?.starred_at);
          assert.deepEqual(yield* done(winner), { ...target, status: "done" });
          assert.deepEqual(yield* fixture.snapshot, starred);
          yield* rejectsWithoutChanges(fixture, fixture.write(target, "skipped", winner));
          yield* rejectsWithoutChanges(fixture, fixture.write(target, "pending", winner));
          yield* rejectsWithoutChanges(fixture, fixture.write(target, "skipped", loser));
        }),
    );

    for (const edited of ["task", "actor"] as const) {
      it.effect(`rejects an observed request and an exact retry after changing the ${edited}`, () =>
        Effect.gen(function* () {
          yield* setTime(localTime(0));
          const fixture = yield* completionFixture("shared");
          const tasks = yield* TaskStore;
          const members = yield* MemberStore;
          const target = fixture.target();
          const done = yield* fixture.observe(target);
          yield* fixture.write(target, "done", done);
          const skipped = yield* fixture.observe(target);

          if (edited === "task") {
            yield* tasks.updateTask(
              fixture.task.id,
              { ...fixture.details, title: "Water only the seedlings" },
              fixture.task.version,
            );
          } else {
            yield* members.update(
              fixture.ada.id,
              { ...fixture.ada, name: "Ada L" },
              fixture.ada.version,
            );
          }

          yield* rejectsWithoutChanges(fixture, fixture.write(target, "skipped", skipped));
          yield* rejectsWithoutChanges(fixture, fixture.write(target, "done", done));
        }),
      );
    }

    for (const source of ["ordinary", "routine", "preparation"] as const) {
      it.effect(
        `an undo by ${source} expires the receipt without restoring the pending revision`,
        () =>
          Effect.gen(function* () {
            yield* setTime(localTime(0));
            const fixture = yield* completionFixture("personal");
            const tasks = yield* TaskStore;
            const target = { ...fixture.target(), memberId: fixture.ada.id };
            const stalePending = yield* fixture.observe(target);
            const done = yield* fixture.observe(target);
            const pending = yield* fixture.snapshot;
            assert.lengthOf(pending.revisions, 0);

            yield* fixture.write(target, "done", done);
            const committed = yield* fixture.snapshot;

            if (source === "preparation") {
              const atMs = yield* Clock.currentTimeMillis;
              yield* rewardTransaction(fixture.sql)(
                Effect.gen(function* () {
                  const task = yield* tasks.getLockedTask(target.taskId);
                  yield* tasks.applyPreparationCompletion(
                    task,
                    { target, timeZone, status: "pending" },
                    {
                      version: SecureRandom.uuidV4Unsafe(),
                      operationId: SecureRandom.uuidV4Unsafe(),
                      request: "linked-undo",
                      atMs,
                    },
                  );
                }),
              );
            } else if (source === "routine") {
              const routine = yield* tasks.routine({
                memberId: fixture.ada.id,
                day: modelDate(0),
                timeZone,
              });

              const [step] = routine.steps;
              assert.isDefined(step);
              yield* fixture.write(
                target,
                "pending",
                {
                  taskVersion: step.occurrence.taskVersion,
                  slotVersion: step.slot.slotVersion,
                  actorVersion: fixture.ada.version,
                  operationId: SecureRandom.uuidV4Unsafe(),
                },
                fixture.ada.id,
              );
            } else {
              yield* fixture.write(target, "pending");
            }

            const undone = yield* fixture.snapshot;
            assert.lengthOf(undone.completions, 0);
            assert.lengthOf(undone.credit, 0);
            assert.isDefined(undone.revisions[0]);
            assert.notEqual(undone.revisions[0].version, stalePending.slotVersion);
            assert.notEqual(undone.revisions[0].version, committed.revisions[0]?.version);
            assert.notEqual(undone.revisions[0].operation_id, done.operationId);
            yield* rejectsWithoutChanges(fixture, fixture.write(target, "done", done));
            yield* rejectsWithoutChanges(fixture, fixture.write(target, "skipped", stalePending));
          }),
      );
    }

    it.effect(
      "preserves one priced personal Done and publication count on retry and closed-cycle rejection",
      () =>
        Effect.gen(function* () {
          yield* setTime(localTime(0));
          const fixture = yield* completionFixture("cycle");
          const allowances = yield* AllowancesStore;
          const [chore] = (yield* allowances.list()).chores;
          assert.isDefined(chore);
          const rule = yield* allowances.setChore(fixture.task.id, 250, chore.version);
          yield* fixture.write(fixture.target(1, fixture.sam.id), "skipped");
          const target = fixture.target();
          const guard = yield* fixture.observe(target);
          const before = yield* fixture.snapshot;
          yield* fixture.write(target, "done", guard);
          assert.equal((yield* fixture.snapshot).changes, before.changes + 1);
          const review = allowances.review(fixture.ada.id);
          const original = yield* review;
          assert.deepEqual(
            original.candidates.map(({ amountMinor }) => amountMinor),
            [250],
          );
          assert.deepEqual((yield* allowances.review(fixture.sam.id)).candidates, []);
          yield* allowances.setChore(fixture.task.id, 450, rule.version);
          const closed = yield* fixture.snapshot;
          assert.deepEqual(
            closed.occurrences.map((row) => row.occurrenceKey),
            [modelDate(1), modelDate(2)],
          );
          yield* fixture.write(target, "done", guard);
          assert.deepEqual(yield* fixture.snapshot, closed);
          assert.deepEqual(yield* review, original);
          const fresh = yield* fixture.observe(target);
          yield* rejectsWithoutChanges(fixture, fixture.write(target, "done", fresh));
          assert.deepEqual(yield* review, original);
          assert.deepEqual(yield* fixture.snapshot, closed);
        }),
    );

    it.effect(
      "rejects a fresh guarded no-op for a finished cycle but accepts its exact retry",
      () =>
        Effect.gen(function* () {
          yield* setTime(localTime(0));
          const fixture = yield* completionFixture("cycle");
          const ada = fixture.target();
          const sam = fixture.target(1, fixture.sam.id);
          yield* fixture.write(ada, "done");
          const partial = yield* fixture.snapshot;
          assert.deepEqual(
            partial.occurrences.map((row) => row.occurrenceKey),
            [modelDate(1)],
          );

          const guard = yield* fixture.observe(sam);
          yield* fixture.write(sam, "skipped", guard);
          const advanced = yield* fixture.snapshot;
          assert.deepEqual(
            advanced.occurrences.map((row) => row.occurrenceKey),
            [modelDate(1), modelDate(2)],
          );

          yield* fixture.write(sam, "skipped", guard);
          assert.deepEqual(yield* fixture.snapshot, advanced);

          const fresh = yield* fixture.observe(sam);
          yield* rejectsWithoutChanges(fixture, fixture.write(sam, "skipped", fresh));

          yield* fixture.write(sam, "skipped");
          const legacyNoop = yield* fixture.snapshot;
          assert.deepEqual(legacyNoop, { ...advanced, changes: advanced.changes + 1 });
        }),
    );

    it.effect("uses the late board date, then blocks old undo until later activity is undone", () =>
      Effect.gen(function* () {
        yield* setTime(localTime(0));
        const fixture = yield* completionFixture("cycle");
        const ada = fixture.target();
        const sam = fixture.target(1, fixture.sam.id);
        yield* fixture.write(ada, "done");
        yield* setTime(localTime(2));
        yield* fixture.write(sam, "skipped", yield* fixture.observe(sam));
        const finished = yield* fixture.snapshot;
        assert.deepEqual(
          finished.occurrences.map((row) => row.occurrenceKey),
          [modelDate(1), modelDate(3)],
        );
        assert.equal(
          finished.completions.find((row) => row.cycle_finished === 1)?.local_day,
          modelDate(2),
        );

        const undo = yield* fixture.observe(sam);
        const later = fixture.target(3);
        yield* fixture.write(later, "done");
        yield* rejectsWithoutChanges(fixture, fixture.write(sam, "pending", undo));

        const delayed = fixture.target(3, fixture.sam.id);
        const delayedGuard = yield* fixture.observe(delayed);
        yield* fixture.write(later, "pending");
        yield* fixture.write(sam, "pending", undo);
        yield* rejectsWithoutChanges(fixture, fixture.write(delayed, "done", delayedGuard));
      }),
    );
  });
});
