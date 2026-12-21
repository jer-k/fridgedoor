import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const allowanceAccountsTable = "fridgedoor_allowance_accounts";

export const allowanceRatesTable = "fridgedoor_allowance_rates";

export const allowanceChoresTable = "fridgedoor_allowance_chores";

export const allowanceOffersTable = "fridgedoor_allowance_offers";

export const allowanceEntriesTable = "fridgedoor_allowance_entries";

export const allowanceReceiptsTable = "fridgedoor_allowance_receipts";

export const migrateAllowances = Effect.fn(function* (membersTable: string, tasksTable: string) {
  const sql = yield* SqlClient.SqlClient;
  const accounts = sql(allowanceAccountsTable);
  const rates = sql(allowanceRatesTable);
  const chores = sql(allowanceChoresTable);
  const offers = sql(allowanceOffersTable);
  const entries = sql(allowanceEntriesTable);
  const receipts = sql(allowanceReceiptsTable);

  yield* sql`CREATE TABLE ${accounts} (
    member_id TEXT NOT NULL PRIMARY KEY REFERENCES ${sql(membersTable)}(id) ON DELETE CASCADE,
    incarnation TEXT NOT NULL UNIQUE,
    ledger_version TEXT NOT NULL,
    time_zone TEXT
  )`;
  yield* sql`INSERT INTO ${accounts} (member_id, incarnation, ledger_version)
    SELECT id, 'existing:' || id, 'existing:' || id FROM ${sql(membersTable)}`;

  yield* sql`CREATE TABLE ${rates} (
    member_incarnation TEXT NOT NULL REFERENCES ${accounts}(incarnation) ON DELETE CASCADE,
    effective_from TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 0 AND 2147483647),
    version TEXT NOT NULL,
    PRIMARY KEY (member_incarnation, effective_from)
  )`;

  yield* sql`CREATE TABLE ${chores} (
    task_id TEXT NOT NULL PRIMARY KEY REFERENCES ${sql(tasksTable)}(id) ON DELETE CASCADE,
    incarnation TEXT NOT NULL UNIQUE,
    amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 0 AND 2147483647),
    version TEXT NOT NULL
  )`;

  yield* sql`CREATE TABLE ${offers} (
    id TEXT NOT NULL UNIQUE,
    task_incarnation TEXT NOT NULL REFERENCES ${chores}(incarnation) ON DELETE CASCADE,
    member_incarnation TEXT NOT NULL REFERENCES ${accounts}(incarnation) ON DELETE CASCADE,
    occurrence_key TEXT NOT NULL,
    part_of_day TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 1 AND 2147483647),
    task_title TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    completion_zone TEXT NOT NULL,
    completion_version TEXT NOT NULL,
    PRIMARY KEY (task_incarnation, member_incarnation, occurrence_key, part_of_day)
  )`;
  yield* sql`CREATE INDEX ${sql("fridgedoor_allowance_offers_member_idx")}
    ON ${offers}(member_incarnation)`;

  yield* sql`CREATE TABLE ${entries} (
    id TEXT NOT NULL PRIMARY KEY,
    member_id TEXT NOT NULL,
    member_incarnation TEXT NOT NULL,
    amount_minor BIGINT NOT NULL CHECK (amount_minor <> 0),
    recorded_at_ms BIGINT NOT NULL,
    earning_id TEXT UNIQUE,
    reverses_id TEXT UNIQUE REFERENCES ${entries}(id),
    data TEXT NOT NULL
  )`;
  yield* sql`CREATE INDEX ${sql("fridgedoor_allowance_entries_incarnation_idx")}
    ON ${entries}(member_incarnation)`;
  yield* sql`CREATE INDEX ${sql("fridgedoor_allowance_entries_history_idx")}
    ON ${entries}(member_id, recorded_at_ms, id)`;

  yield* sql`CREATE TABLE ${receipts} (
    request_id TEXT NOT NULL PRIMARY KEY,
    request TEXT NOT NULL,
    receipt TEXT NOT NULL
  )`;
});
