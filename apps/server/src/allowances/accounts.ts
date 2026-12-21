import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import type { SqlClient, Statement } from "effect/sql";
import { membersTable } from "../migrations/index.ts";
import { allowanceAccountsTable } from "./migration.ts";

/** Repair members inserted by an older writer under the shared member and allowance lock. */
export const ensureAccounts = Effect.fn(function* (
  sql: SqlClient.SqlClient,
  filter: Statement.Fragment,
) {
  const accounts = sql(allowanceAccountsTable);

  const missing = yield* sql<{ readonly id: string }>`
    SELECT m.id FROM ${sql(membersTable)} m
    WHERE ${filter} AND NOT EXISTS (
      SELECT 1 FROM ${accounts} a WHERE a.member_id = m.id
    )
  `;

  for (const { id } of missing) {
    const incarnation = SecureRandom.uuidV4Unsafe();
    yield* sql`INSERT INTO ${accounts} (member_id, incarnation, ledger_version)
      VALUES (${id}, ${incarnation}, ${incarnation})
      ON CONFLICT (member_id) DO NOTHING`;
  }
});
