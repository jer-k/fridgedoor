import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const membersTable = "fridgedoor_members";

export const ownersTable = "fridgedoor_calendar_owners";

/** Append new migrations by numeric ID. Each must run on SQLite and Postgres. */
export const migrations = {
  "1_members_and_calendar_owners": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const members = sql(membersTable);

    yield* sql`
      CREATE TABLE ${members} (
        id TEXT NOT NULL PRIMARY KEY,
        name TEXT NOT NULL,
        colour TEXT NOT NULL,
        version TEXT NOT NULL
      )
    `;
    yield* sql`
      CREATE TABLE ${sql(ownersTable)} (
        namespace TEXT NOT NULL,
        calendar_id TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('local', 'ics', 'google', 'caldav')),
        member_id TEXT REFERENCES ${members}(id) ON DELETE RESTRICT,
        PRIMARY KEY (namespace, calendar_id)
      )
    `;
    yield* sql`
      CREATE INDEX ${sql("fridgedoor_calendar_owners_member_idx")}
      ON ${sql(ownersTable)}(member_id, namespace)
    `;
  }),
};
