import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import type { SqlClient, Statement } from "effect/sql";
import { rewardAccountsTable, rewardWriteLockTable } from "./migration.ts";

/** Acquire the database-wide reward write lock before reading or taking any resource locks. */
export const rewardTransaction =
  (sql: SqlClient.SqlClient) =>
  <A, E, R>(operation: Effect.Effect<A, E, R>) =>
    sql.withTransaction(
      Effect.andThen(sql`UPDATE ${sql(rewardWriteLockTable)} SET id = id WHERE id = 1`, operation),
    );

/** Invalidate reviews for members whose credited stars or displayed identity have changed. */
export const reviseRewardBalances = (sql: SqlClient.SqlClient, memberIds: Statement.Fragment) =>
  sql`UPDATE ${sql(rewardAccountsTable)} SET balance_version = ${SecureRandom.uuidV4Unsafe()} || ':' || incarnation
    WHERE member_id IN (${memberIds})`;
