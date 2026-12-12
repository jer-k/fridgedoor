import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { listItemsTable, listsTable } from "./lists.ts";

export const listAislesTable = "fridgedoor_list_aisles";

export const listItemAssignmentsTable = "fridgedoor_list_item_assignments";

/** Migration 19 adds an independent aisle catalog and item placements to shared lists. */
export const migrateListAisles = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const aisles = sql(listAislesTable);
  const assignments = sql(listItemAssignmentsTable);

  yield* sql`ALTER TABLE ${sql(listsTable)} ADD COLUMN aisles_version TEXT NOT NULL DEFAULT 'initial'`;

  yield* sql`CREATE TABLE ${aisles} (
    list_id TEXT NOT NULL REFERENCES ${sql(listsTable)}(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    version TEXT NOT NULL,
    name TEXT,
    original_name TEXT,
    position INTEGER,
    PRIMARY KEY (list_id, id),
    CHECK (
      (name IS NOT NULL AND original_name IS NOT NULL AND position IS NOT NULL AND position >= 0)
      OR (name IS NULL AND original_name IS NULL AND position IS NULL)
    )
  )`;

  yield* sql`CREATE TABLE ${assignments} (
    list_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    aisle_id TEXT,
    version TEXT NOT NULL,
    PRIMARY KEY (list_id, item_id),
    FOREIGN KEY (list_id, item_id) REFERENCES ${sql(listItemsTable)}(list_id, id) ON DELETE CASCADE,
    FOREIGN KEY (list_id, aisle_id) REFERENCES ${aisles}(list_id, id)
  )`;

  yield* sql`CREATE INDEX ${sql("fridgedoor_list_item_assignments_aisle_idx")}
    ON ${assignments}(list_id, aisle_id)`;
});
