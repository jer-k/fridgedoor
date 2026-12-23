import { AllowanceReviewRequired, Conflict } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import type { SqlClient } from "effect/sql";
import { liveRecognition } from "../tasks/recognition.ts";
import {
  allowanceAccountsTable,
  allowanceChoresTable,
  allowanceOffersTable,
  allowanceEntriesTable,
} from "./migration.ts";
import { allowanceReads } from "./read.ts";

/** Check the reviewed member and any earnings under the same lock as postings and deletion. */
export const checkMemberRemoval = Effect.fn(function* (
  sql: SqlClient.SqlClient,
  id: string,
  expected: string,
) {
  const { readAccount, candidates } = allowanceReads(sql);
  const current = yield* readAccount(id);

  if (current.row.member_version !== expected) return yield* new Conflict({ id });

  if (current.account.balanceMinor !== 0 || (yield* candidates(current)).length > 0) {
    return yield* new AllowanceReviewRequired({ id, memberId: id });
  }
});

/** Require review of live, unposted chore bonuses before deletion or disabling the bonus. */
export const checkPendingChoreBonuses = Effect.fn(function* (sql: SqlClient.SqlClient, id: string) {
  const live = sql`SELECT r.member_id, r.occurrence_key, r.part_of_day, r.completion_version
    ${liveRecognition(sql)} AND r.task_id = ${id}`;

  const [offer] = yield* sql<{ readonly member_id: string }>`
    SELECT a.member_id FROM ${sql(allowanceOffersTable)} o
    JOIN ${sql(allowanceChoresTable)} c ON c.incarnation = o.task_incarnation
    JOIN ${sql(allowanceAccountsTable)} a ON a.incarnation = o.member_incarnation
    JOIN (${live}) r ON r.member_id = a.member_id AND r.occurrence_key = o.occurrence_key
      AND r.part_of_day = o.part_of_day AND r.completion_version = o.completion_version
    WHERE c.task_id = ${id}
      AND NOT EXISTS (SELECT 1 FROM ${sql(allowanceEntriesTable)} e WHERE e.earning_id = o.id)
    ORDER BY a.member_id LIMIT 1
  `;

  if (offer !== undefined)
    return yield* new AllowanceReviewRequired({ id, memberId: offer.member_id });
});
