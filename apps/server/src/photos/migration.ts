import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { linksTable } from "../displays/pairing-migration.ts";

export const libraryTable = "fridgedoor_photo_library";

export const photosTable = "fridgedoor_photos";

export const albumsTable = "fridgedoor_photo_albums";

export const entriesTable = "fridgedoor_album_photos";

export const grantsTable = "fridgedoor_album_grants";

export const migratePhotos = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE ${sql(libraryTable)} (id INTEGER PRIMARY KEY CHECK (id=1), revision INTEGER NOT NULL)`;
  yield* sql`INSERT INTO ${sql(libraryTable)} (id, revision) VALUES (1,0)`;
  yield* sql`CREATE TABLE ${sql(photosTable)} (
    id TEXT PRIMARY KEY, position INTEGER NOT NULL UNIQUE, slide TEXT NOT NULL, thumbnail TEXT NOT NULL)`;
  yield* sql`CREATE TABLE ${sql(albumsTable)} (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, revision INTEGER NOT NULL, shuffle INTEGER NOT NULL DEFAULT 0)`;
  yield* sql`CREATE TABLE ${sql(entriesTable)} (
    album_id TEXT NOT NULL REFERENCES ${sql(albumsTable)}(id) ON DELETE CASCADE,
    photo_id TEXT NOT NULL REFERENCES ${sql(photosTable)}(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, PRIMARY KEY (album_id,photo_id))`;
  yield* sql`CREATE TABLE ${sql(grantsTable)} (
    grant_id TEXT PRIMARY KEY,
    link_id TEXT NOT NULL UNIQUE REFERENCES ${sql(linksTable)}(link_id) ON DELETE CASCADE,
    album_id TEXT NOT NULL REFERENCES ${sql(albumsTable)}(id) ON DELETE CASCADE,
    code_hash TEXT, expires_at BIGINT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    accepted INTEGER NOT NULL DEFAULT 0, key_hash TEXT, CHECK ((key_hash IS NULL) <> (code_hash IS NULL)))`;
});
