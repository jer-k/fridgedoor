import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const rewardsTable = "fridgedoor_rewards";

export const rewardAccountsTable = "fridgedoor_reward_accounts";

export const rewardReceiptsTable = "fridgedoor_reward_receipts";

export const rewardWriteLockTable = "fridgedoor_reward_write_lock";

export const migrateRewards = Effect.fn(function* (membersTable: string) {
  const sql = yield* SqlClient.SqlClient;
  const rewards = sql(rewardsTable);
  const accounts = sql(rewardAccountsTable);
  const receipts = sql(rewardReceiptsTable);
  const lock = sql(rewardWriteLockTable);

  yield* sql`CREATE TABLE ${rewards} (
    id TEXT NOT NULL PRIMARY KEY,
    name TEXT NOT NULL,
    star_cost INTEGER NOT NULL CHECK (star_cost BETWEEN 1 AND 2147483647),
    archived INTEGER NOT NULL CHECK (archived IN (0, 1)),
    version TEXT NOT NULL
  )`;

  yield* sql`CREATE TABLE ${accounts} (
    member_id TEXT NOT NULL PRIMARY KEY REFERENCES ${sql(membersTable)}(id) ON DELETE CASCADE,
    incarnation TEXT NOT NULL UNIQUE,
    balance_version TEXT NOT NULL,
    goal_version TEXT NOT NULL,
    reward_id TEXT REFERENCES ${rewards}(id) ON DELETE SET NULL
  )`;

  yield* sql`INSERT INTO ${accounts} (member_id, incarnation, balance_version, goal_version)
    SELECT id, 'existing:' || id, 'existing:' || id, 'existing:' || id FROM ${sql(membersTable)}`;

  yield* sql`CREATE TABLE ${receipts} (
    request_id TEXT NOT NULL PRIMARY KEY,
    member_id TEXT NOT NULL,
    member_incarnation TEXT NOT NULL,
    star_cost INTEGER NOT NULL CHECK (star_cost BETWEEN 1 AND 2147483647),
    redeemed_at_ms BIGINT NOT NULL,
    request TEXT NOT NULL,
    receipt TEXT NOT NULL
  )`;

  yield* sql`CREATE INDEX ${sql("fridgedoor_reward_receipts_incarnation_idx")}
    ON ${receipts}(member_incarnation)`;
  yield* sql`CREATE INDEX ${sql("fridgedoor_reward_receipts_member_idx")}
    ON ${receipts}(member_id, redeemed_at_ms, request_id)`;

  yield* sql`CREATE TABLE ${lock} (id INTEGER NOT NULL PRIMARY KEY CHECK (id = 1))`;
  yield* sql`INSERT INTO ${lock} (id) VALUES (1)`;
});
