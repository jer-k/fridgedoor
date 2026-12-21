import type { Task } from "@fridgedoor/domain/tasks";
import { Effect } from "effect";
import { ensureAccounts } from "./accounts.ts";
import { SecureRandom } from "effect/crypto";
import type { SqlClient } from "effect/sql";
import type { SlotKey } from "../tasks/slot-revisions.ts";
import { allowanceAccountsTable, allowanceChoresTable, allowanceOffersTable } from "./migration.ts";

/** Snapshot the first eligible completion of a personal slot. Recompletion keeps its original price. */
export const recordAllowanceCompletion = (
  sql: SqlClient.SqlClient,
  task: Task,
  slot: SlotKey,
  completedAt: string,
  completionTimeZone: string,
  version: string,
) =>
  Effect.andThen(
    ensureAccounts(sql, sql`m.id = ${slot.slot}`),
    sql`
  INSERT INTO ${sql(allowanceOffersTable)} (
    id, task_incarnation, member_incarnation, occurrence_key, part_of_day,
    amount_minor, task_title, completed_at, completion_zone, completion_version
  )
  SELECT ${SecureRandom.uuidV4Unsafe()}, c.incarnation, a.incarnation, ${slot.occurrence_key},
    ${slot.part_of_day}, c.amount_minor, ${task.title}, ${completedAt}, ${completionTimeZone}, ${version}
  FROM ${sql(allowanceChoresTable)} c CROSS JOIN ${sql(allowanceAccountsTable)} a
  WHERE c.task_id = ${task.id} AND a.member_id = ${slot.slot} AND c.amount_minor > 0
  ON CONFLICT (task_incarnation, member_incarnation, occurrence_key, part_of_day) DO UPDATE
  SET completed_at = excluded.completed_at, completion_zone = excluded.completion_zone,
    completion_version = excluded.completion_version
`,
  );
