import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const listsTable = "fridgedoor_lists";

export const listItemsTable = "fridgedoor_list_items";

export const listBatchesTable = "fridgedoor_list_batches";

export const listTemplatesTable = "fridgedoor_list_templates";

export const listTemplateItemsTable = "fridgedoor_list_template_items";

export const migrateLists = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const lists = sql(listsTable);

  yield* sql`CREATE TABLE ${lists} (
    id TEXT NOT NULL PRIMARY KEY,
    name TEXT NOT NULL,
    original_name TEXT NOT NULL,
    version TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1))
  )`;

  yield* sql`CREATE TABLE ${sql(listItemsTable)} (
    list_id TEXT NOT NULL REFERENCES ${lists}(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    text TEXT NOT NULL,
    original_text TEXT NOT NULL,
    checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0, 1)),
    position INTEGER NOT NULL,
    version TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    PRIMARY KEY (list_id, id),
    UNIQUE (list_id, position)
  )`;

  yield* sql`CREATE TABLE ${sql(listBatchesTable)} (
    list_id TEXT NOT NULL REFERENCES ${lists}(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    result TEXT NOT NULL,
    PRIMARY KEY (list_id, request_id)
  )`;
});

export const migrateListTemplates = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const templates = sql(listTemplatesTable);

  yield* sql`ALTER TABLE ${sql(listsTable)} ADD COLUMN template_fingerprint TEXT`;

  yield* sql`CREATE TABLE ${templates} (
    id TEXT NOT NULL PRIMARY KEY,
    version TEXT NOT NULL,
    name TEXT,
    fingerprint TEXT,
    CHECK ((name IS NULL) = (fingerprint IS NULL))
  )`;

  yield* sql`CREATE TABLE ${sql(listTemplateItemsTable)} (
    template_id TEXT NOT NULL REFERENCES ${templates}(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (template_id, position)
  )`;
});
