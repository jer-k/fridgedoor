import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { linksTable } from "../displays/pairing-migration.ts";

export const deliveriesTable = "fridgedoor_push_deliveries";

export const migratePush = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const links = sql(linksTable);
  yield* sql`ALTER TABLE ${links} ADD COLUMN push_revision TEXT`;
  yield* sql`ALTER TABLE ${links} ADD COLUMN push_key TEXT`;
  yield* sql`ALTER TABLE ${links} ADD COLUMN push_subscription TEXT`;
  yield* sql`ALTER TABLE ${links} ADD COLUMN push_zone TEXT`;
  yield* sql`ALTER TABLE ${links} ADD COLUMN push_test_after BIGINT`;
  yield* sql`CREATE TABLE ${sql(deliveriesTable)} (
    link_id TEXT NOT NULL REFERENCES ${links}(link_id) ON DELETE CASCADE,
    reminder TEXT NOT NULL,
    attempts INTEGER NOT NULL,
    retry_after BIGINT,
    seen_at BIGINT NOT NULL,
    PRIMARY KEY (link_id, reminder)
  )`;
});
