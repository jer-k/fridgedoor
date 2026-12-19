import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const announcementsTable = "fridgedoor_announcements";

export const migrateAnnouncements = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`CREATE TABLE ${sql(announcementsTable)} (
    id TEXT NOT NULL PRIMARY KEY,
    text TEXT,
    pinned INTEGER NOT NULL CHECK (pinned IN (0, 1)),
    version TEXT NOT NULL,
    original_text TEXT,
    previous_version TEXT,
    previous_field TEXT CHECK (previous_field IN ('text', 'pinned')),
    CHECK ((previous_version IS NULL) = (previous_field IS NULL)),
    CHECK (
      (text IS NOT NULL AND original_text IS NOT NULL)
      OR (text IS NULL AND original_text IS NULL AND pinned = 0 AND previous_version IS NULL)
    )
  )`;
});
