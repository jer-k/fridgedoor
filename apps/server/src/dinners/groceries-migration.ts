import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const weekGroceriesReceiptsTable = "fridgedoor_week_groceries_receipts";

export const migrateWeekGroceriesReceipts = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`CREATE TABLE ${sql(weekGroceriesReceiptsTable)} (
    request_id TEXT NOT NULL PRIMARY KEY,
    fingerprint TEXT NOT NULL,
    result TEXT
  )`;
});
