import { assert, describe, layer } from "@effect/vitest";
import {
  AllowanceCorrectionSource,
  WeeklyAllowanceSource,
  type AllowanceReceipt,
} from "@fridgedoor/domain/allowances";
import { AllowanceReviewRequired } from "@fridgedoor/domain/shared";
import { AfterCompletionSchedule, type TaskDetails } from "@fridgedoor/domain/tasks";
import { Effect, Option, Result } from "effect";
import {
  allowanceAccountsTable,
  allowanceChoresTable,
  allowanceEntriesTable,
} from "../../src/allowances/migration.ts";
import { MemberStore } from "../../src/members/store.ts";
import { rewardTransaction } from "../../src/rewards/write.ts";
import { TaskStore } from "../../src/tasks/store.ts";
import {
  ada,
  allowanceFixture,
  approval,
  confirmation,
  databases,
  overlap,
  settlement,
  taskDetails,
  taskId,
} from "./allowances-fixture.ts";

const races = ["approve", "retry", "undo", "pay", "remove", "remove after decline"] as const;

describe.each(databases)("Allowance replays on $dialect", ({ fixtureLayer, dialect }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect.each(races)("holds a real transaction against %s", (race) =>
      Effect.gen(function* () {
        const f = yield* allowanceFixture(2);
        const members = yield* MemberStore;

        yield* Effect.gen(function* () {
          yield* f.earn();
          const first = approval(1, yield* f.candidate());
          const approve = f.allowance.approve(first);
          const remove = members.remove(ada.id, f.memberVersion);

          const unchangedWhileOpen = (before: number) =>
            Effect.map(f.changes, (n) => assert.equal(n, before));

          if (race === "undo") {
            const before = yield* f.changes;

            const [, late] = yield* overlap(
              f.sql,
              f.undo(),
              Effect.result(approve),
              unchangedWhileOpen(before),
            );

            assert.equal(Option.getOrThrow(Result.getFailure(late))._tag, "Conflict");
            assert.equal(yield* f.changes, before + 1);
            assert.deepEqual((yield* f.review).candidates, []);
            assert.deepEqual((yield* f.allowance.history()).entries, []);

            return;
          }

          if (race === "remove after decline") {
            const before = yield* f.changes;
            const decline = { ...first, reason: "Settled earlier" };

            const [receipt] = yield* overlap(
              f.sql,
              f.allowance.decline(decline),
              remove,
              unchangedWhileOpen(before),
            );

            assert.equal(yield* f.changes, before + 2);
            assert.deepEqual(yield* f.allowance.decline(decline), receipt);
            assert.equal((yield* f.allowance.history()).entries.length, 2);

            return;
          }

          if (race === "pay") {
            yield* approve;
            yield* f.earn(2);
            const pay = settlement(2, (yield* f.review).account);
            const second = approval(3, yield* f.candidate(2));
            const before = yield* f.changes;

            const [receipt, late] = yield* overlap(
              f.sql,
              f.allowance.approve(second),
              Effect.result(f.allowance.markPaid(pay)),
              unchangedWhileOpen(before),
            );

            assert.equal(receipt.balanceMinor, 3);
            assert.equal(Option.getOrThrow(Result.getFailure(late))._tag, "Conflict");
            assert.equal(yield* f.changes, before + 1);
            assert.equal((yield* f.review).account.balanceMinor, 3);

            return;
          }

          const another: Effect.Effect<
            Result.Result<AllowanceReceipt | void, { readonly _tag: string }>
          > =
            race === "remove"
              ? Effect.result(remove)
              : Effect.result(
                  f.allowance.approve(race === "retry" ? first : { ...first, ...confirmation(2) }),
                );

          const before = yield* f.changes;

          const [receipt, second] = yield* overlap(
            f.sql,
            approve,
            another,
            unchangedWhileOpen(before),
          );

          assert.equal(receipt.balanceMinor, 1);

          if (race === "retry") {
            assert.deepEqual(second, Result.succeed(receipt));
          } else {
            assert.equal(
              Option.getOrThrow(Result.getFailure(second))._tag,
              race === "remove" ? "AllowanceReviewRequired" : "Conflict",
            );
          }

          assert.equal(yield* f.changes, before + 1);
          assert.equal((yield* f.allowance.history()).entries.length, 1);
        }).pipe(f.withClock);
      }),
    );

    it.effect.each(["completion", "disable"] as const)(
      "serializes completion and turning the bonus off with %s first",
      (first) =>
        Effect.gen(function* () {
          const f = yield* allowanceFixture(1);

          yield* Effect.gen(function* () {
            const [rule] = (yield* f.allowance.list()).chores;
            assert.isDefined(rule);
            const disable = f.allowance.setChore(rule.taskId, 0, rule.version);
            const before = yield* f.changes;
            const whileOpen = Effect.map(f.changes, (n) => assert.equal(n, before));

            if (first === "completion") {
              const [, result] = yield* overlap(f.sql, f.earn(), Effect.result(disable), whileOpen);
              assert.isTrue(Result.isFailure(result), "The pending bonus must block the save");
              assert.deepEqual(
                Option.getOrThrow(Result.getFailure(result)),
                new AllowanceReviewRequired({ id: rule.taskId, memberId: ada.id }),
              );
              assert.deepEqual((yield* f.allowance.list()).chores, [rule]);
              assert.equal((yield* f.candidate()).amountMinor, rule.amountMinor);
            } else {
              const [disabled] = yield* overlap(f.sql, disable, f.earn(), whileOpen);
              assert.equal(disabled.amountMinor, 0);
              assert.deepEqual((yield* f.allowance.list()).chores, [disabled]);
              assert.deepEqual((yield* f.review).candidates, []);
            }

            assert.equal(yield* f.changes, before + (first === "completion" ? 1 : 2));
            assert.deepEqual((yield* f.allowance.history()).entries, []);
          }).pipe(f.withClock);
        }),
    );

    it.effect.each(["approval", "disable"] as const)(
      "serializes approval and turning the bonus off with %s first",
      (first) =>
        Effect.gen(function* () {
          const f = yield* allowanceFixture(1);

          yield* Effect.gen(function* () {
            yield* f.earn();
            const [rule] = (yield* f.allowance.list()).chores;
            assert.isDefined(rule);
            const disable = f.allowance.setChore(rule.taskId, 0, rule.version);
            const approve = f.allowance.approve(approval(1, yield* f.candidate()));
            const before = yield* f.changes;
            const whileOpen = Effect.map(f.changes, (n) => assert.equal(n, before));

            if (first === "approval") {
              const [receipt, disabled] = yield* overlap(f.sql, approve, disable, whileOpen);
              assert.equal(receipt.balanceMinor, rule.amountMinor);
              assert.equal(disabled.amountMinor, 0);
            } else {
              const holdRejection = rewardTransaction(f.sql)(Effect.result(disable));
              const [result, receipt] = yield* overlap(f.sql, holdRejection, approve, whileOpen);
              assert.isTrue(Result.isFailure(result), "The pending bonus must block the save");
              assert.deepEqual(
                Option.getOrThrow(Result.getFailure(result)),
                new AllowanceReviewRequired({ id: rule.taskId, memberId: ada.id }),
              );
              assert.equal(receipt.balanceMinor, rule.amountMinor);
              assert.deepEqual((yield* f.allowance.list()).chores, [rule]);
              assert.equal(yield* f.changes, before + 1);
              assert.equal((yield* disable).amountMinor, 0);
            }

            assert.equal(yield* f.changes, before + 2);
            assert.deepEqual((yield* f.review).candidates, []);
            assert.lengthOf((yield* f.allowance.history()).entries, 1);
          }).pipe(f.withClock);
        }),
    );

    it.effect.each(["undo", "decline", "approve"] as const)(
      "turns a bonus off after %s resolves the last waiting earning",
      (resolve) =>
        Effect.gen(function* () {
          const f = yield* allowanceFixture(1);

          yield* Effect.gen(function* () {
            yield* f.earn();
            const earned = yield* f.candidate();
            const rule = yield* f.setBonus(1, 2);
            assert.deepEqual(yield* f.candidate(), earned);

            const before = yield* f.rows;
            const stale = yield* f.allowance.setChore(rule.taskId, 0, "stale").pipe(Effect.flip);
            assert.equal(stale._tag, "Conflict");

            const disable = f.allowance.setChore(rule.taskId, 0, rule.version);
            assert.deepEqual(
              yield* disable.pipe(Effect.flip),
              new AllowanceReviewRequired({ id: rule.taskId, memberId: ada.id }),
            );
            assert.deepEqual(yield* f.rows, before);

            const reviewed = approval(1, earned);

            if (resolve === "undo") yield* f.undo();
            else if (resolve === "decline")
              yield* f.allowance.decline({ ...reviewed, reason: "Settled earlier" });
            else yield* f.allowance.approve(reviewed);

            const disabled = yield* disable;
            assert.equal(disabled.amountMinor, 0);
            const after = yield* f.rows;
            assert.deepEqual(
              yield* f.allowance.setChore(rule.taskId, 0, disabled.version),
              disabled,
            );
            assert.deepEqual(yield* f.rows, after);

            if (resolve === "undo") yield* f.earn();

            assert.deepEqual((yield* f.review).candidates, []);
          }).pipe(f.withClock);
        }),
    );

    it.effect("keeps an already-disabled bonus and its waiting earning on a zero save", () =>
      Effect.gen(function* () {
        const f = yield* allowanceFixture(1);

        yield* Effect.gen(function* () {
          yield* f.earn();
          const earned = yield* f.candidate();
          yield* f.sql`UPDATE ${f.sql(allowanceChoresTable)} SET amount_minor = 0
            WHERE task_id = ${taskId()}`;

          const [rule] = (yield* f.allowance.list()).chores;
          assert.isDefined(rule);

          const before = yield* f.rows;
          assert.deepEqual(yield* f.allowance.setChore(rule.taskId, 0, rule.version), rule);
          assert.deepEqual(yield* f.candidate(), earned);
          assert.deepEqual(yield* f.rows, before);
        }).pipe(f.withClock);
      }),
    );

    it.effect("returns original receipts after correction, settlement and member reuse", () =>
      Effect.gen(function* () {
        const f = yield* allowanceFixture(2);
        const members = yield* MemberStore;
        yield* Effect.gen(function* () {
          yield* f.earn();
          yield* f.earn(2);
          const first = yield* f.candidate();
          const second = yield* f.candidate(2);
          const request = { ...approval(1, first), reason: "Already covered" };
          const before = yield* f.rows;

          const rejected = yield* f.allowance
            .approve(approval(2, first, { ...second, version: "old" }))
            .pipe(Effect.flip);

          assert.equal(rejected._tag, "Conflict");
          assert.deepEqual(yield* f.rows, before);

          const declined = yield* f.allowance.decline(request);
          const [earning, offset] = declined.entries;
          assert.isDefined(earning);
          assert.isDefined(offset);
          assert.equal(declined.balanceMinor, 0);
          assert.equal(earning.amountMinor, 1);
          assert.equal(offset.amountMinor, -1);
          assert.equal(earning.recordedAt, offset.recordedAt);
          assert.deepEqual(offset.decline, { earningEntryId: earning.id, reason: request.reason });
          assert.deepEqual(earning.decline, offset.decline);
          assert.deepEqual(
            offset.source,
            AllowanceCorrectionSource.make({ entryId: earning.id, reason: request.reason }),
          );
          const tiedHistory = yield* f.allowance.history();
          assert.deepEqual(
            tiedHistory.entries.map(({ id }) => id),
            [earning.id, offset.id].sort().reverse(),
          );

          const reverse = (n: number, entryId: string) =>
            f.allowance.correct({ ...confirmation(n), entryId, reason: "Ledger correction" });

          const restored = yield* reverse(3, offset.id);
          const [successor] = restored.entries;
          assert.isDefined(successor);
          assert.equal(restored.balanceMinor, 1);
          assert.deepEqual(yield* reverse(3, offset.id), restored);
          assert.equal((yield* reverse(4, offset.id).pipe(Effect.flip))._tag, "Conflict");
          assert.equal((yield* reverse(5, earning.id).pipe(Effect.flip))._tag, "Conflict");
          assert.equal((yield* reverse(6, successor.id)).balanceMinor, 0);

          const earned = yield* f.allowance.approve(approval(7, second));
          const [another] = earned.entries;
          assert.isDefined(another);
          const { account } = yield* f.review;
          const pay = settlement(8, account);

          for (const amountMinor of [1, 3]) {
            assert.equal(
              (yield* f.allowance.markPaid({ ...pay, amountMinor }).pipe(Effect.flip))._tag,
              "Conflict",
            );
          }

          const paid = yield* f.allowance.markPaid(pay);
          assert.equal(paid.balanceMinor, 0);
          assert.equal(
            (yield* f.allowance.markPaid({ ...pay, ...confirmation(9) }).pipe(Effect.flip))._tag,
            "Conflict",
          );
          assert.equal((yield* reverse(10, another.id)).balanceMinor, -2);

          const credit = {
            ...settlement(11, (yield* f.review).account),
            reason: "Clear the credit",
          };

          assert.equal(
            (yield* f.allowance.clearCredit({ ...credit, amountMinor: 1 }).pipe(Effect.flip))._tag,
            "Conflict",
          );
          assert.equal(
            (yield* f.allowance
              .clearCredit({ ...credit, balanceVersion: credit.requestId })
              .pipe(Effect.flip))._tag,
            "Conflict",
          );
          assert.equal((yield* f.allowance.clearCredit(credit)).balanceMinor, 0);

          yield* f.undo();
          yield* f.setBonus(1, 100);
          yield* f.earn();
          assert.deepEqual((yield* f.review).candidates, []);
          const original = (yield* f.review).account.memberIncarnation;
          yield* members.remove(ada.id, f.memberVersion);
          const removed = yield* f.rows;
          assert.deepEqual(yield* f.allowance.decline(request), declined);
          assert.deepEqual(yield* f.allowance.markPaid(pay), paid);
          assert.equal(
            (yield* f.allowance.decline({ ...request, reason: "Changed" }).pipe(Effect.flip))._tag,
            "Conflict",
          );
          assert.equal(
            (yield* f.allowance.approve(approval(1, first)).pipe(Effect.flip))._tag,
            "Conflict",
          );
          assert.deepEqual(yield* f.rows, removed);

          yield* members.create(ada.id, ada);
          const current = yield* f.review;
          assert.notEqual(current.account.memberIncarnation, original);
          assert.equal(current.account.balanceMinor, 0);
          assert.deepEqual(current.candidates, []);
          assert.equal((yield* reverse(12, successor.id).pipe(Effect.flip))._tag, "Conflict");
          const history = yield* f.allowance.history(ada.id);
          assert.isTrue(
            history.entries.every(({ memberIncarnation }) => memberIncarnation === original),
          );
          assert.equal(
            history.entries.reduce((sum, entry) => sum + entry.amountMinor, 0),
            0,
          );
        }).pipe(f.withClock);
      }),
    );

    it.effect(
      "blocks pending deletions and preserves the original chore across edits and recompletion",
      () =>
        Effect.gen(function* () {
          const f = yield* allowanceFixture(1);
          const members = yield* MemberStore;
          const tasks = yield* TaskStore;
          yield* Effect.gen(function* () {
            yield* f.setBonus(1, 4);
            yield* f.earn();
            const original = yield* f.candidate();

            const readTask = Effect.map(tasks.listTasks(), (tasks) => {
              const [task] = tasks;
              assert.isDefined(task);

              return task;
            });

            const removeTask = Effect.flatMap(readTask, ({ id, version }) =>
              tasks.removeTask(id, version),
            );

            const before = yield* f.rows;
            assert.equal((yield* removeTask.pipe(Effect.flip))._tag, "AllowanceReviewRequired");
            assert.equal(
              (yield* members.remove(ada.id, f.memberVersion).pipe(Effect.flip))._tag,
              "AllowanceReviewRequired",
            );
            assert.deepEqual(yield* f.rows, before);

            const update = (changes: TaskDetails) =>
              Effect.flatMap(readTask, (task) =>
                tasks.updateTask(task.id, { ...task, ...changes }, task.version),
              );

            for (const edit of [
              { ...taskDetails, assignees: [] },
              { ...taskDetails, completion: "any" },
              { ...taskDetails, partsOfDay: ["morning"] },
              {
                ...taskDetails,
                schedule: AfterCompletionSchedule.make({ start: "2026-10-25", everyDays: 1 }),
              },
            ] as const) {
              yield* update(edit);
              assert.deepEqual(yield* f.candidate(), original);
            }

            yield* update({ ...taskDetails, title: "New title" });
            yield* f.setBonus(1, 3);
            assert.deepEqual(yield* f.candidate(), original);

            for (const amount of [5, 0, 2]) {
              yield* f.undo();
              assert.deepEqual((yield* f.review).candidates, []);
              yield* f.setBonus(1, amount);
              yield* f.earn();

              if (amount === 0) {
                assert.deepEqual((yield* f.review).candidates, []);
                yield* f.setBonus(1, 2);
                assert.deepEqual((yield* f.review).candidates, []);
              } else {
                const restored = yield* f.candidate();
                assert.equal(restored.id, original.id);
                assert.notEqual(restored.version, original.version);
                assert.equal(restored.amountMinor, 4);
                assert.deepEqual(restored.source, original.source);
                assert.equal(
                  (yield* f.allowance.approve(approval(1, original)).pipe(Effect.flip))._tag,
                  "Conflict",
                );
              }
            }

            const posted = yield* f.allowance.approve(approval(1, yield* f.candidate()));
            yield* removeTask;
            yield* tasks.createTask(taskId(), taskDetails);
            assert.equal((yield* f.allowance.list()).chores[0]?.amountMinor, 0);
            yield* f.setBonus(1, 3);
            yield* f.earn();
            const next = yield* f.candidate();
            assert.notEqual(next.id, original.id);
            assert.equal(next.amountMinor, 3);
            assert.deepEqual((yield* f.allowance.history()).entries, posted.entries);
          }).pipe(f.withClock);
        }),
    );

    it.effect("serializes the fallback zone change before the first weekly rate write", () =>
      Effect.gen(function* () {
        const f = yield* allowanceFixture();
        const { account } = yield* f.review;
        const zone = yield* f.zones.get;

        const [updated, posting] = yield* overlap(
          f.sql,
          f.zones.update({ ...zone, timeZone: "America/Los_Angeles" }),
          Effect.result(f.allowance.setWeekly(ada.id, 250, account.weekly.version)),
        );

        assert.equal(updated.timeZone, "America/Los_Angeles");
        assert.equal(Option.getOrThrow(Result.getFailure(posting))._tag, "Conflict");
        const current = yield* f.review;
        const saved = yield* f.allowance.setWeekly(ada.id, 250, current.account.weekly.version);
        assert.equal(saved.weekly.timeZone, updated.timeZone);
      }),
    );

    it.effect(
      "keeps the last same-Monday edit, rejects rollover and honors the saved zone through DST",
      () =>
        Effect.gen(function* () {
          const f = yield* allowanceFixture();
          yield* Effect.gen(function* () {
            yield* f.zones.update({ ...(yield* f.zones.get), timeZone: "America/Los_Angeles" });

            const change = Effect.fnUntraced(function* (amount: number) {
              const { account } = yield* f.review;

              return yield* f.allowance.setWeekly(ada.id, amount, account.weekly.version);
            });

            const first = yield* change(200);
            assert.equal(first.weekly.nextEffectiveFrom, "2026-10-26");
            const saved = yield* change(350);
            const unchanged = yield* f.rows;
            assert.deepEqual(yield* change(350), saved);
            assert.deepEqual(yield* f.rows, unchanged);

            yield* f.at("2026-10-26T07:00:00Z");
            assert.equal(
              (yield* f.allowance.setWeekly(ada.id, 350, saved.weekly.version).pipe(Effect.flip))
                ._tag,
              "Conflict",
            );
            yield* change(0);
            yield* f.zones.update({ ...(yield* f.zones.get), timeZone: "Asia/Tokyo" });
            yield* f.at("2026-11-02T07:59:59Z");
            assert.deepEqual((yield* f.review).candidates, []);
            yield* f.at("2026-11-02T08:00:00Z");
            const now = yield* f.review;
            assert.equal(now.account.weekly.timeZone, "America/Los_Angeles");
            assert.deepEqual(
              now.candidates.map(({ amountMinor, source }) => [amountMinor, source]),
              [
                [
                  350,
                  WeeklyAllowanceSource.make({
                    weekStart: "2026-10-26",
                    timeZone: "America/Los_Angeles",
                  }),
                ],
              ],
            );
            yield* change(500);
            yield* f.at("2026-11-16T08:00:00Z");
            const { candidates } = yield* f.review;
            assert.deepEqual(
              candidates.map(({ amountMinor }) => amountMinor),
              [350, 500],
            );
            const posted = yield* f.allowance.approve(approval(1, ...candidates));
            assert.equal(posted.balanceMinor, 850);
            yield* f.at("2026-11-16T07:59:59Z");
            assert.deepEqual((yield* f.review).candidates, []);
            yield* f.at("2026-11-16T08:00:00Z");
            assert.deepEqual((yield* f.review).candidates, []);
          }).pipe(f.withClock);
        }),
    );

    it.effect(
      "repairs legacy accounts and rolls back a posting above the safe integer ceiling",
      () =>
        Effect.gen(function* () {
          const f = yield* allowanceFixture(2);
          const sql = f.sql;
          yield* sql`DELETE FROM ${sql(allowanceAccountsTable)} WHERE member_id = ${ada.id}`;
          const { account } = yield* f.review;
          assert.equal(yield* f.changes, 0);
          assert.equal(
            (yield* f.allowance.list()).accounts[0]?.memberIncarnation,
            account.memberIncarnation,
          );

          yield* f.earn();
          yield* f.earn(2);
          const starting = Number.MAX_SAFE_INTEGER - 1;
          yield* sql`INSERT INTO ${sql(allowanceEntriesTable)}
          (id, member_id, member_incarnation, amount_minor, recorded_at_ms, data)
          VALUES ('seed', ${ada.id}, ${account.memberIncarnation}, ${starting}, 0, '{}')`;

          const [raw] = yield* sql<{ balance: unknown }>`
          SELECT SUM(amount_minor) AS balance FROM ${sql(allowanceEntriesTable)}`;

          assert.equal(raw?.balance, dialect === "Postgres" ? String(starting) : starting);

          const { candidates } = yield* f.review;
          const byAmount = [...candidates].sort((a, b) => a.amountMinor - b.amountMinor);
          const [one] = byAmount;
          assert.isDefined(one);
          const before = yield* f.rows;
          assert.equal(
            (yield* f.allowance.approve(approval(1, ...byAmount)).pipe(Effect.flip))._tag,
            "Conflict",
          );
          assert.deepEqual(yield* f.rows, before);
          assert.equal(
            (yield* f.allowance.approve(approval(1, one))).balanceMinor,
            Number.MAX_SAFE_INTEGER,
          );
          const paid = yield* f.allowance.markPaid(settlement(2, (yield* f.review).account));
          assert.equal(paid.entries[0]?.amountMinor, -Number.MAX_SAFE_INTEGER);
          assert.equal(paid.balanceMinor, 0);
          assert.equal((yield* f.review).account.balanceMinor, 0);
        }),
    );

    it.effect("records the current behavior when the wall clock rewinds across Monday", () =>
      Effect.gen(function* () {
        const f = yield* allowanceFixture();
        const members = yield* MemberStore;

        yield* Effect.gen(function* () {
          const initial = yield* f.review;
          yield* f.allowance.setWeekly(ada.id, 250, initial.account.weekly.version);
          yield* f.at("2026-11-02T00:00:00Z");

          const closed = yield* f.review;
          assert.deepEqual(
            closed.candidates.map(({ amountMinor }) => amountMinor),
            [250],
          );
          assert.equal(
            (yield* members.remove(ada.id, f.memberVersion).pipe(Effect.flip))._tag,
            "AllowanceReviewRequired",
          );
          yield* f.allowance.setWeekly(ada.id, 500, closed.account.weekly.version);
          yield* f.at("2026-10-25T23:59:59Z");

          const rewound = yield* f.review;
          assert.deepEqual(rewound.candidates, []);
          assert.equal(rewound.account.weekly.amountMinor, 500);
          assert.equal(rewound.account.weekly.nextEffectiveFrom, "2026-10-26");

          const unchanged = yield* f.rows;
          const noOp = yield* f.allowance.setWeekly(ada.id, 500, rewound.account.weekly.version);
          assert.equal(noOp.weekly.effectiveFrom, "2026-11-09");
          assert.deepEqual(yield* f.rows, unchanged);
          yield* f.allowance.setWeekly(ada.id, 750, rewound.account.weekly.version);
          yield* f.at("2026-11-02T00:00:00Z");

          const reopened = yield* f.review;
          assert.deepEqual(
            reopened.candidates.map(({ amountMinor }) => amountMinor),
            [750],
          );
          assert.equal(reopened.candidates[0]?.id, closed.candidates[0]?.id);
          assert.notEqual(reopened.candidates[0]?.version, closed.candidates[0]?.version);
          yield* f.at("2026-11-01T23:59:59Z");
          yield* members.remove(ada.id, f.memberVersion);
          assert.deepEqual((yield* f.allowance.list()).accounts, []);
        }).pipe(f.withClock);
      }),
    );
  });
});
