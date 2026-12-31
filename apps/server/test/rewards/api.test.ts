import { assert, describe, it } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import {
  RewardReceipt,
  type MemberRewards,
  type Reward,
  type RewardRedemption,
} from "@fridgedoor/domain/rewards";
import { OnceSchedule, type TaskDetails } from "@fridgedoor/domain/tasks";
import { Effect, Result, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClient, HttpClientRequest } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { Migrator, SqlClient } from "effect/sql";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  householdTimeZoneTable,
  membersTable,
  migrations,
  taskAssigneesTable,
  taskCompletionsTable,
  taskRecognitionTable,
  tasksTable,
} from "../../src/migrations/index.ts";
import { clientLayer } from "../../src/node/database.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

import { rewardsServer } from "./http-server.ts";

const runFile = promisify(execFile);

const sqliteFile = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-member-rewards-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(Effect.map((dir) => join(dir, "household.sqlite")));

const client = HttpApiClient.make(FridgedoorApi);

const member = { id: "ada", name: "Ada", colour: "blue" };

const params = { memberId: member.id };

const rewardDraft = { id: "story", name: "Choose a bedtime story", starCost: 1 };

const zone = { timeZone: "UTC" };

const taskDetails = {
  title: "Water plants",
  assignees: [member.id],
  completion: "each",
  partsOfDay: [],
  schedule: OnceSchedule.make({}),
  position: 0,
} satisfies TaskDetails;

const target = (taskId: string) => ({
  taskId,
  memberId: member.id,
  occurrenceKey: "once",
  partOfDay: null,
});

const redemption = (account: MemberRewards, reward: Reward): RewardRedemption => ({
  memberId: account.memberId,
  rewardId: reward.id,
  requestId: SecureRandom.uuidV4Unsafe(),
  rewardVersion: reward.version,
  balanceVersion: account.balance.version,
  confirmed: true,
});

const earnStar = Effect.fnUntraced(function* (taskId: string) {
  const { tasks, taskRecognition } = yield* client;
  const task = yield* tasks.create({ payload: { ...taskDetails, id: taskId } });
  yield* tasks.complete({ query: zone, payload: { ...target(taskId), status: "done" } });
  const [review] = yield* taskRecognition.list({ query: { taskId } });
  assert.isDefined(review);
  const star = yield* taskRecognition.set({ payload: { ...review, starred: true } });

  return { task, star };
});

const priorMigrations = Migrator.make({})({
  loader: Migrator.fromRecord(
    Object.fromEntries(
      Object.entries(migrations).filter(([name]) => Number.parseInt(name, 10) < 29),
    ),
  ),
  table: "fridgedoor_migrations",
});

const seedExistingStar = Effect.gen(function* () {
  yield* priorMigrations;

  const sql = yield* SqlClient.SqlClient;
  const version = SecureRandom.uuidV4Unsafe();
  const taskId = "existing-task";
  const at = "2032-01-01T08:00:00Z";
  const { assignees, ...data } = taskDetails;

  yield* sql`UPDATE ${sql(householdTimeZoneTable)} SET time_zone = 'Pacific/Auckland', version = 3 WHERE singleton = 1`;
  yield* sql`INSERT INTO ${sql(membersTable)} (id, name, colour, version)
    VALUES (${member.id}, ${member.name}, ${member.colour}, ${version})`;
  yield* sql`INSERT INTO ${sql(tasksTable)} (id, data, version)
    VALUES (${taskId}, ${JSON.stringify(data)}, ${version})`;
  yield* sql`INSERT INTO ${sql(taskAssigneesTable)} (task_id, member_id, position)
    VALUES (${taskId}, ${assignees[0]}, 0)`;
  yield* sql`INSERT INTO ${sql(taskCompletionsTable)}
    (task_id, occurrence_key, part_of_day, slot, completed_by, status, at, at_ms, local_day)
    VALUES (${taskId}, 'once', '', ${member.id}, ${member.id}, 'done', ${at}, ${Date.parse(at)}, '2032-01-01')`;
  yield* sql`INSERT INTO ${sql(taskRecognitionTable)}
    (task_id, occurrence_key, part_of_day, member_id, completion_version, recognition_version, starred_at)
    VALUES (${taskId}, 'once', '', ${member.id}, ${version}, ${version}, ${at})`;
});

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", database: sqliteFile },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", database: isolatedPostgresUrl(pg) }]),
])("Rewards HTTP on $dialect", ({ database }) => {
  it.effect(
    "upgrades existing stars and replays a durable receipt after deleting the member and restarting HTTP",
    () =>
      Effect.gen(function* () {
        const url = yield* database;
        yield* seedExistingStar.pipe(Effect.provide(clientLayer(url)), Effect.scoped);

        const { request, receipt } = yield* Effect.gen(function* () {
          const { rewards, members, householdTimeZone } = yield* client;
          assert.deepEqual(yield* householdTimeZone.get(), {
            timeZone: "Pacific/Auckland",
            version: 3,
          });
          const before = yield* rewards.getMember({ params });
          assert.include(before.balance, { earned: 1, spent: 0, available: 1, shortfall: 0 });
          const reward = yield* rewards.create({ payload: rewardDraft });

          const goal = yield* rewards.setGoal({
            params,
            payload: {
              goalVersion: before.goalVersion,
              reward: { id: reward.id, version: reward.version },
            },
          });

          assert.deepEqual(goal.goal, { reward, starsToGo: 0 });
          assert.deepEqual(yield* rewards.history({ query: {} }), []);

          const request = redemption(goal, reward);
          const receipt = yield* rewards.redeem({ payload: request });
          assert.include(receipt.balance, { earned: 1, spent: 1, available: 0, shortfall: 0 });

          const original = yield* members.get({ params });

          const renamed = yield* members.update({
            params,
            payload: { ...original, name: "Ada renamed" },
          });

          const afterRename = yield* rewards.getMember({ params });
          assert.equal(afterRename.memberIncarnation, before.memberIncarnation);
          assert.equal(afterRename.memberName, renamed.name);
          assert.equal(afterRename.balance.spent, 1);
          assert.notEqual(afterRename.balance.version, receipt.balance.version);

          const edited = yield* rewards.update({
            params: { rewardId: reward.id },
            payload: { version: reward.version, name: "Read together", starCost: 2 },
          });

          const archived = yield* rewards.archive({
            params: { rewardId: edited.id },
            payload: { version: edited.version },
          });

          assert.isTrue(archived.archived);
          const afterArchive = yield* rewards.getMember({ params });
          assert.deepEqual(afterArchive.goal, { reward: archived, starsToGo: 2 });
          yield* members.remove({ params, query: { version: renamed.version } });

          return { request, receipt };
        }).pipe(Effect.provide(rewardsServer(url)), Effect.scoped);

        const replayScript = fileURLToPath(new URL("./replay.ts", import.meta.url));

        const { stdout } = yield* Effect.promise(() =>
          runFile(process.execPath, [replayScript], {
            env: {
              ...process.env,
              REWARDS_TEST_DATABASE: url,
              REWARDS_TEST_REDEMPTION: JSON.stringify(request),
            },
            timeout: 10000,
          }),
        );

        const restarted = yield* Schema.decodeEffect(Schema.fromJsonString(RewardReceipt))(stdout);

        assert.deepEqual(restarted, receipt);

        yield* Effect.gen(function* () {
          const { rewards, members } = yield* client;

          const changed = yield* rewards
            .redeem({
              payload: { ...request, balanceVersion: receipt.balance.version },
            })
            .pipe(Effect.flip);

          assert.equal(changed._tag, "Conflict");

          yield* members.create({ payload: member });
          const current = yield* rewards.getMember({ params });
          assert.notEqual(current.memberIncarnation, receipt.memberIncarnation);
          assert.include(current.balance, { earned: 0, spent: 0, available: 0, shortfall: 0 });
          assert.isNull(current.goal);
          assert.deepEqual(yield* rewards.history({ query: params }), [receipt]);
          assert.include(receipt, {
            memberName: member.name,
            rewardName: rewardDraft.name,
            starCost: 1,
          });

          const reused = yield* rewards.create({ payload: rewardDraft }).pipe(Effect.flip);
          assert.equal(reused._tag, "Conflict");

          const stale = yield* rewards
            .redeem({
              payload: { ...request, requestId: SecureRandom.uuidV4Unsafe() },
            })
            .pipe(Effect.flip);

          assert.equal(stale._tag, "RewardReviewChanged");
        }).pipe(Effect.provide(rewardsServer(url)), Effect.scoped);
      }),
    20000,
  );

  it.effect("validates explicit confirmation and rejects same-count review changes", () =>
    Effect.gen(function* () {
      const url = yield* database;
      yield* Effect.gen(function* () {
        const { rewards, members, tasks, taskRecognition } = yield* client;
        const http = yield* HttpClient.HttpClient;
        yield* members.create({ payload: member });

        for (const starCost of [0, -1, 1.5, 1000]) {
          const invalid = HttpClientRequest.post("/api/rewards").pipe(
            HttpClientRequest.bodyJsonUnsafe({ ...rewardDraft, starCost }),
          );

          assert.equal((yield* http.execute(invalid)).status, 400);
        }

        const initial = yield* rewards.create({ payload: { ...rewardDraft, starCost: 999 } });
        assert.equal(initial.starCost, 999);

        const invalidEdit = HttpClientRequest.put(`/api/rewards/${initial.id}`).pipe(
          HttpClientRequest.bodyJsonUnsafe({
            version: initial.version,
            name: initial.name,
            starCost: 1000,
          }),
        );

        assert.equal((yield* http.execute(invalidEdit)).status, 400);

        const reward = yield* rewards.update({
          params: { rewardId: initial.id },
          payload: { version: initial.version, name: initial.name, starCost: 1 },
        });

        const { star } = yield* earnStar("first");
        const account = () => rewards.getMember({ params });
        const reviewed = yield* account();
        const request = redemption(reviewed, reward);

        const missingConfirmation = HttpClientRequest.post("/api/reward-redemptions").pipe(
          HttpClientRequest.bodyJsonUnsafe({ ...request, confirmed: false }),
        );

        assert.equal((yield* http.execute(missingConfirmation)).status, 400);
        assert.deepEqual(yield* rewards.history({ query: {} }), []);

        yield* taskRecognition.set({ payload: { ...star, starred: false } });
        const { task } = yield* earnStar("replacement");
        assert.equal((yield* account()).balance.earned, reviewed.balance.earned);
        const stale = yield* rewards.redeem({ payload: request }).pipe(Effect.flip);
        assert.equal(stale._tag, "RewardReviewChanged");

        const expectStale = Effect.fnUntraced(function* (review: MemberRewards) {
          const error = yield* rewards
            .redeem({ payload: redemption(review, reward) })
            .pipe(Effect.flip);

          assert.equal(error._tag, "RewardReviewChanged");
        });

        yield* rewards.redeem({ payload: redemption(yield* account(), reward) });
        const spent = yield* account();
        yield* tasks.undo({
          query: { ...zone, taskId: task.id, memberId: member.id, occurrenceKey: "once" },
        });
        yield* expectStale(spent);
        const debt = yield* account();
        assert.include(debt.balance, { earned: 0, spent: 1, available: 0, shortfall: 1 });

        const insufficient = yield* rewards
          .redeem({
            payload: redemption(debt, reward),
          })
          .pipe(Effect.flip);

        assert.equal(insufficient._tag, "InsufficientRewardStars");
        assert.include(insufficient, { available: 0, starCost: 1 });

        yield* tasks.complete({ query: zone, payload: { ...target(task.id), status: "done" } });
        const [again] = yield* taskRecognition.list({ query: { taskId: task.id } });
        assert.isDefined(again);
        yield* taskRecognition.set({ payload: { ...again, starred: true } });
        const restored = yield* account();
        assert.include(restored.balance, { earned: 1, spent: 1, available: 0, shortfall: 0 });
        yield* tasks.complete({ query: zone, payload: { ...target(task.id), status: "skipped" } });
        yield* expectStale(restored);
        assert.include((yield* account()).balance, {
          earned: 0,
          spent: 1,
          available: 0,
          shortfall: 1,
        });

        const { task: reconciler } = yield* earnStar("reconcile");
        assert.include((yield* account()).balance, {
          earned: 1,
          spent: 1,
          available: 0,
          shortfall: 0,
        });

        const reassigned = yield* tasks.update({
          params: { taskId: reconciler.id },
          payload: { ...reconciler, assignees: [] },
        });

        const afterReassignment = yield* account();
        assert.equal(afterReassignment.balance.earned, 1);
        yield* tasks.remove({
          params: { taskId: reassigned.id },
          query: { version: reassigned.version },
        });
        yield* expectStale(afterReassignment);
        assert.include((yield* account()).balance, {
          earned: 0,
          spent: 1,
          available: 0,
          shortfall: 1,
        });
        assert.lengthOf(yield* rewards.history({ query: {} }), 1);
      }).pipe(Effect.provide(rewardsServer(url)));
    }),
  );

  it.effect("serializes two HTTP displays and concurrent withdrawal of a credited star", () =>
    Effect.gen(function* () {
      const url = yield* database;
      yield* Effect.gen(function* () {
        const { rewards, members, taskRecognition } = yield* client;
        yield* members.create({ payload: member });
        const reward = yield* rewards.create({ payload: rewardDraft });
        const account = () => rewards.getMember({ params });
        const { star } = yield* earnStar("only-star");

        const review = yield* account();
        const requests = [redemption(review, reward), redemption(review, reward)];

        const results = yield* Effect.forEach(
          requests,
          (payload) => rewards.redeem({ payload }).pipe(Effect.result),
          { concurrency: "unbounded" },
        );

        assert.lengthOf(results.filter(Result.isSuccess), 1);
        assert.lengthOf(results.filter(Result.isFailure), 1);
        const history = yield* rewards.history({ query: {} });
        assert.lengthOf(history, 1);
        const original = requests.find(({ requestId }) => requestId === history[0]?.requestId);
        assert.isDefined(original);

        const exactRetries = yield* Effect.all(
          [rewards.redeem({ payload: original }), rewards.redeem({ payload: original })],
          { concurrency: "unbounded" },
        );

        assert.deepEqual(exactRetries, [history[0], history[0]]);

        const { star: second } = yield* earnStar("second-star");
        const reviewed = yield* account();

        const [result] = yield* Effect.all(
          [
            rewards.redeem({ payload: redemption(reviewed, reward) }).pipe(Effect.result),
            taskRecognition.set({ payload: { ...second, starred: false } }),
          ],
          { concurrency: "unbounded" },
        );

        const succeeded = Result.isSuccess(result);

        if (Result.isFailure(result)) assert.equal(result.failure._tag, "RewardReviewChanged");

        assert.include((yield* account()).balance, {
          earned: 1,
          spent: succeeded ? 2 : 1,
          available: 0,
          shortfall: succeeded ? 1 : 0,
        });
        assert.deepEqual(yield* taskRecognition.list({ query: { taskId: star.taskId } }), [star]);
      }).pipe(Effect.provide(rewardsServer(url)));
    }),
  );
});
