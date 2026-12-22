import { assert, describe, layer } from "@effect/vitest";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { calendar, event, utc } from "@fridgedoor/calendar/testing";
import { RewardReviewChanged } from "@fridgedoor/domain/rewards";
import { PreparationLink } from "@fridgedoor/domain/departure-preparation";
import { Clock, Deferred, Effect, Fiber, Predicate, Result } from "effect";
import type { SqlClient } from "effect/sql";
import { DeparturePreparationStore } from "../../src/departure-preparation/store.ts";
import { MemberStore } from "../../src/members/store.ts";
import { TaskStore } from "../../src/tasks/store.ts";
import { TravelService } from "../../src/travel/service.ts";
import {
  ada,
  redemption,
  requestId,
  rewardsDatabases,
  rewardsFixture,
  sam,
  timeZone,
} from "./rewards-fixture.ts";

const races = ["second review", "same request", "unstar", "delete member", "change price"] as const;

/** Hold an actual store write uncommitted while a second writer starts on another fiber. */
const overlap = Effect.fnUntraced(function* <A, E, R, B, F, S>(
  sql: SqlClient.SqlClient,
  first: Effect.Effect<A, E, R>,
  second: Effect.Effect<B, F, S>,
) {
  const postgres = sql.onDialectOrElse({ pg: () => true, orElse: () => false });
  const ready = yield* Deferred.make<number>();
  const release = yield* Deferred.make<void>();

  const holder = yield* sql
    .withTransaction(
      Effect.gen(function* () {
        const result = yield* first;

        const [connection] = postgres
          ? yield* sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`
          : [];

        yield* Deferred.succeed(ready, connection?.pid ?? 0);
        yield* Deferred.await(release);

        return result;
      }),
    )
    .pipe(Effect.forkChild);

  const pid = yield* Deferred.await(ready).pipe(Effect.timeout("3 seconds"));
  const contender = yield* second.pipe(Effect.forkChild({ startImmediately: true }));

  if (postgres) {
    yield* sql<{ blocked: boolean }>`SELECT EXISTS (
      SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock'
      AND ${pid} = ANY(pg_blocking_pids(pid))
    ) AS blocked`.pipe(
      Effect.repeat({ until: ([row]) => row?.blocked === true }),
      Effect.timeout("3 seconds"),
    );
  }

  yield* Deferred.succeed(release, undefined);

  return [yield* Fiber.join(holder), yield* Fiber.join(contender)] as const;
});

describe.each(rewardsDatabases)("Reward ledger replays on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect.each(races)("serializes a redemption with %s", (race) =>
      Effect.gen(function* () {
        const f = yield* rewardsFixture(2);
        const tasks = yield* TaskStore;
        const members = yield* MemberStore;
        const firstStar = yield* f.earn();
        yield* f.earn(ada.id, "plants-2");
        const reward = f.initialReward;
        const request = redemption(yield* f.rewards.getMember(ada.id), reward, 1);
        const another = { ...request, requestId: requestId(2) };
        const before = yield* f.changes;

        if (race === "second review" || race === "same request") {
          const [receipt, second] = yield* overlap(
            f.sql,
            f.rewards.redeem(request),
            f.rewards.redeem(race === "same request" ? request : another).pipe(Effect.result),
          );

          assert.deepEqual(
            second,
            race === "same request"
              ? Result.succeed(receipt)
              : Result.fail(new RewardReviewChanged({ memberId: ada.id, rewardId: reward.id })),
          );
          assert.deepEqual(yield* f.rewards.history(), [receipt]);
          assert.equal((yield* f.rewards.getMember(ada.id)).balance.available, 1);
          assert.equal(yield* f.changes, before + 1);

          return;
        }

        const revision = Effect.gen(function* () {
          if (race === "unstar") yield* tasks.setRecognition({ ...firstStar, starred: false });
          else if (race === "delete member") yield* members.remove(ada.id, f.memberVersion);
          else yield* f.rewards.update(reward.id, { ...reward, starCost: 2 });
        });

        const [, rejected] = yield* overlap(
          f.sql,
          revision,
          f.rewards.redeem(request).pipe(Effect.flip),
        );

        assert.equal(rejected._tag, "RewardReviewChanged");
        assert.deepEqual(yield* f.rewards.history(), []);
        assert.equal(yield* f.changes, before + 1);
      }),
    );

    it.effect(
      "only the original ID retries a lost response, even with enough stars left for a second purchase",
      () =>
        Effect.gen(function* () {
          const f = yield* rewardsFixture(2);
          yield* f.earn();
          yield* f.earn(ada.id, "plants-2");
          const request = redemption(yield* f.rewards.getMember(ada.id), f.initialReward, 1);
          const receipt = yield* f.rewards.redeem(request);
          const committed = yield* f.rows;
          const renewed = { ...request, requestId: requestId(2) };
          assert.equal(
            (yield* f.rewards.redeem(renewed).pipe(Effect.flip))._tag,
            "RewardReviewChanged",
          );
          assert.deepEqual(yield* f.rewards.redeem(request), receipt);
          assert.deepEqual(yield* f.rows, committed);

          const fresh = redemption(yield* f.rewards.getMember(ada.id), f.initialReward, 2);
          assert.equal((yield* f.rewards.redeem(fresh)).balance.spent, 2);
        }),
    );

    it.effect(
      "isolates member incarnations and preserves the original receipt after revisions",
      () =>
        Effect.gen(function* () {
          const f = yield* rewardsFixture();
          const tasks = yield* TaskStore;
          const members = yield* MemberStore;
          yield* f.earn();
          yield* f.earn(sam.id);
          const reward = f.initialReward;
          const original = yield* f.rewards.getMember(ada.id);
          const samBefore = yield* f.rewards.getMember(sam.id);

          const goal = yield* f.rewards.setGoal(ada.id, {
            goalVersion: original.goalVersion,
            reward: { id: reward.id, version: reward.version },
          });

          const request = redemption(goal, reward, 1);
          const receipt = yield* f.rewards.redeem(request);
          assert.deepEqual((yield* f.rewards.getMember(ada.id)).goal?.reward, reward);

          const renamed = yield* members.update(
            ada.id,
            { ...ada, name: "Ada renamed" },
            f.memberVersion,
          );

          const edited = yield* f.rewards.update(reward.id, {
            ...reward,
            name: "Read together",
            starCost: 2,
          });

          yield* f.rewards.archive(reward.id, edited.version);
          yield* members.remove(ada.id, renamed.version);
          assert.deepEqual(yield* f.rewards.redeem(request), receipt);
          yield* members.create(ada.id, ada);

          const current = yield* f.rewards.getMember(ada.id);
          assert.notEqual(current.memberIncarnation, original.memberIncarnation);
          assert.notEqual(current.balance.version, original.balance.version);
          assert.notEqual(current.goalVersion, goal.goalVersion);
          assert.include(current.balance, { earned: 0, spent: 0, available: 0, shortfall: 0 });
          assert.isNull(current.goal);
          assert.deepEqual(yield* f.rewards.getMember(sam.id), samBefore);
          assert.deepEqual(yield* tasks.listRecognition({ memberId: ada.id }), []);
          assert.includeDeepMembers(
            [...(yield* f.snapshot).completions],
            [{ task_id: "plants-1", slot: ada.id, status: "done" }],
          );
          assert.deepEqual(yield* f.rewards.history(ada.id), [receipt]);
          assert.deepEqual(yield* f.rewards.history(sam.id), []);

          const recreated = yield* f.rows;
          assert.deepEqual(yield* f.rewards.redeem(request), receipt);
          assert.equal(
            (yield* f.rewards.redeem({ ...request, memberId: sam.id }).pipe(Effect.flip))._tag,
            "Conflict",
          );
          assert.equal(
            (yield* f.rewards.redeem({ ...request, requestId: requestId(2) }).pipe(Effect.flip))
              ._tag,
            "RewardReviewChanged",
          );
          assert.deepEqual(yield* f.rows, recreated);
        }),
    );

    it.effect(
      "revises every credited member on task deletion and preserves credit across both assignment edits",
      () =>
        Effect.gen(function* () {
          const f = yield* rewardsFixture();
          const tasks = yield* TaskStore;
          yield* f.earn();
          yield* f.earn(sam.id);
          const accounts = yield* Effect.forEach([ada.id, sam.id], f.rewards.getMember);
          const task = yield* tasks.getTask("plants-1");

          const original = yield* f.rows;

          const invalid = yield* tasks
            .updateTask(task.id, { ...task, assignees: [ada.id, "unknown"] }, task.version)
            .pipe(Effect.flip);

          assert.equal(invalid._tag, "UnknownTaskMember");
          assert.deepEqual(yield* f.rows, original);

          const reassigned = yield* tasks.updateTask(
            task.id,
            { ...task, assignees: [] },
            task.version,
          );

          yield* tasks.reorder([
            { id: task.id, position: 0, version: reassigned.version, assignees: [sam.id] },
          ]);
          assert.deepEqual(yield* Effect.forEach([ada.id, sam.id], f.rewards.getMember), accounts);

          const edited = yield* tasks.getTask(task.id);
          const before = yield* f.changes;
          yield* tasks.removeTask(task.id, edited.version);
          assert.equal(yield* f.changes, before + 1);

          for (const [index, account] of accounts.entries()) {
            const current = yield* f.rewards.getMember(account.memberId);
            assert.equal(current.balance.earned, 0);
            assert.notEqual(current.balance.version, account.balance.version);
            assert.equal(
              (yield* f.rewards
                .redeem(redemption(account, f.initialReward, index + 1))
                .pipe(Effect.flip))._tag,
              "RewardReviewChanged",
            );
          }
        }),
    );

    it.effect.each(["pending", "skipped"] as const)(
      "revises the affected account when legacy completion becomes %s",
      (status) =>
        Effect.gen(function* () {
          const f = yield* rewardsFixture();
          const tasks = yield* TaskStore;
          const star = yield* f.earn();
          const before = yield* f.rewards.getMember(ada.id);
          const samBefore = yield* f.rewards.getMember(sam.id);

          const starred = yield* f.rows;
          yield* tasks.setRecognition({ ...star, starred: true });
          assert.deepEqual(yield* f.rows, starred);

          const target = f.target();
          yield* status === "pending"
            ? tasks.undo(target, timeZone)
            : tasks.complete({ ...target, status }, timeZone);
          const revised = yield* f.rewards.getMember(ada.id);
          assert.equal(revised.balance.earned, 0);
          assert.notEqual(revised.balance.version, before.balance.version);
          assert.deepEqual(yield* f.rewards.getMember(sam.id), samBefore);
          assert.equal(
            (yield* f.rewards.redeem(redemption(before, f.initialReward, 1)).pipe(Effect.flip))
              ._tag,
            "RewardReviewChanged",
          );
          yield* tasks.complete({ ...target, status: "done" }, timeZone);
          assert.deepEqual((yield* f.rewards.getMember(ada.id)).balance, revised.balance);
        }),
    );

    it.effect(
      "revises a starred balance during guarded routine undo and leaves retries silent",
      () =>
        Effect.gen(function* () {
          const f = yield* rewardsFixture();
          const tasks = yield* TaskStore;
          yield* f.earn();
          const reviewed = yield* f.rewards.getMember(ada.id);
          const now = Temporal.Instant.fromEpochMilliseconds(yield* Clock.currentTimeMillis);

          const [occurrence] = yield* tasks.occurrences({
            from: now.subtract({ hours: 24 }).toString(),
            to: now.add({ hours: 24 }).toString(),
            timeZone,
          });

          assert.isDefined(occurrence);
          const slot = occurrence.slots.find(({ memberId }) => memberId === ada.id);
          assert.isDefined(slot);

          const guard = {
            taskVersion: occurrence.taskVersion,
            slotVersion: slot.slotVersion,
            actorVersion: f.memberVersion,
            operationId: requestId(1),
          };

          const undo = tasks.undo(f.target(), timeZone, ada.id, guard);
          const before = yield* f.changes;
          yield* undo;
          const after = yield* f.rewards.getMember(ada.id);
          assert.equal(after.balance.earned, 0);
          assert.notEqual(after.balance.version, reviewed.balance.version);
          assert.equal(yield* f.changes, before + 1);
          const rows = yield* f.rows;
          yield* undo;
          assert.equal(
            (yield* f.rewards.redeem(redemption(reviewed, f.initialReward, 1)).pipe(Effect.flip))
              ._tag,
            "RewardReviewChanged",
          );
          assert.deepEqual(yield* f.rows, rows);
        }),
    );

    it.effect(
      "rejects ABA star reviews, stale goals and a mismatched member name review atomically",
      () =>
        Effect.gen(function* () {
          const f = yield* rewardsFixture();
          const tasks = yield* TaskStore;
          const members = yield* MemberStore;
          const star = yield* f.earn();
          const reward = f.initialReward;
          const before = yield* f.rewards.getMember(ada.id);
          const stale = redemption(before, reward, 1);
          const unstarred = yield* tasks.setRecognition({ ...star, starred: false });
          yield* tasks.setRecognition({ ...unstarred, starred: true });
          const restarred = yield* f.rewards.getMember(ada.id);
          assert.equal(restarred.balance.earned, before.balance.earned);
          assert.notEqual(restarred.balance.version, before.balance.version);
          const state = yield* f.rows;
          assert.equal(
            (yield* f.rewards.redeem(stale).pipe(Effect.flip))._tag,
            "RewardReviewChanged",
          );
          assert.deepEqual(yield* f.rows, state);

          yield* members.update(ada.id, { ...ada, name: "Ada renamed" }, f.memberVersion);
          const renamed = yield* f.rows;
          assert.equal(
            (yield* f.rewards.redeem(redemption(restarred, reward, 2)).pipe(Effect.flip))._tag,
            "RewardReviewChanged",
          );
          assert.deepEqual(yield* f.rows, renamed);

          const edit = yield* f.rewards.update(reward.id, { ...reward, starCost: 2 });
          const edited = yield* f.rows;

          const goal = {
            goalVersion: before.goalVersion,
            reward: { id: reward.id, version: reward.version },
          };

          assert.equal(
            (yield* f.rewards.setGoal(ada.id, goal).pipe(Effect.flip))._tag,
            "RewardReviewChanged",
          );
          assert.deepEqual(yield* f.rows, edited);
          yield* f.rewards.setGoal(ada.id, {
            ...goal,
            reward: { id: reward.id, version: edit.version },
          });
          const selected = yield* f.rows;
          assert.equal(
            (yield* f.rewards.setGoal(ada.id, { ...goal, reward: null }).pipe(Effect.flip))._tag,
            "Conflict",
          );
          assert.deepEqual(yield* f.rows, selected);
        }),
    );

    it.effect("revises the balance when a linked preparation undo clears a star", () =>
      Effect.gen(function* () {
        const f = yield* rewardsFixture();
        const tasks = yield* TaskStore;
        const calendars = yield* CalendarStore;
        const travel = yield* TravelService;
        const preparation = yield* DeparturePreparationStore;
        const key = { calendarId: "home", uid: "appointment" };
        const now = yield* Clock.currentTimeMillis;

        const start = Temporal.Instant.fromEpochMilliseconds(now + 60 * 60 * 1000).toString({
          smallestUnit: "second",
        });

        yield* calendars.createCalendar(calendar({ id: key.calendarId }));

        const row = yield* calendars.createEvent({
          event: event({ ...key, start: utc(start) }),
          overrides: [],
        });

        yield* travel.set(key, { eventVersion: row.version, travelMinutes: 20, version: null });
        const choices = yield* preparation.choices(key, { timeZone, members: [ada.id] });

        if (!Predicate.isTagged(choices, "Available"))
          return yield* Effect.die("No preparation choices");
        const [choice] = choices.choices;
        assert.isDefined(choice);

        const linked = yield* preparation.change(key, {
          eventVersion: choices.eventVersion,
          travelVersion: choices.travelVersion,
          version: choices.version,
          change: PreparationLink.make({ target: choice.target, timeZone }),
        });

        const command = {
          eventVersion: choices.eventVersion,
          travelVersion: choices.travelVersion,
          target: choice.target,
          timeZone,
        };

        const link = { ...key, linkId: linked.linkId };

        const done = yield* preparation.setCompletion(link, {
          ...command,
          status: "done",
          observed: { status: "pending", slotVersion: null },
          operationId: requestId(1),
        });

        yield* tasks.setRecognition({
          ...(yield* f.recognition(ada.id, "plants-1")),
          starred: true,
        });
        const reviewed = yield* f.rewards.getMember(ada.id);
        const count = yield* f.changes;

        const undo = {
          ...command,
          status: "pending",
          observed: { status: "done", slotVersion: done.slotVersion },
          operationId: requestId(2),
        } as const;

        const pending = yield* preparation.setCompletion(link, undo);
        const after = yield* f.rewards.getMember(ada.id);
        assert.equal(after.balance.earned, 0);
        assert.notEqual(after.balance.version, reviewed.balance.version);
        assert.equal(yield* f.changes, count + 1);
        const rows = yield* f.rows;
        assert.deepEqual(yield* preparation.setCompletion(link, undo), pending);
        assert.equal(
          (yield* f.rewards.redeem(redemption(reviewed, f.initialReward, 1)).pipe(Effect.flip))
            ._tag,
          "RewardReviewChanged",
        );
        assert.deepEqual(yield* f.rows, rows);
      }),
    );
  });
});
