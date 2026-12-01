import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const membersTable = "fridgedoor_members";

export const ownersTable = "fridgedoor_calendar_owners";

export const subscriptionsTable = "fridgedoor_ics_subscriptions";

export const googleAccountsTable = "fridgedoor_google_accounts";

export const googleCalendarsTable = "fridgedoor_google_calendars";

export const caldavAccountsTable = "fridgedoor_caldav_accounts";

export const caldavCalendarsTable = "fridgedoor_caldav_calendars";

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
  "2_ics_subscriptions": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const subscriptions = sql(subscriptionsTable);

    yield* sql`
      CREATE TABLE ${subscriptions} (
        namespace TEXT NOT NULL,
        calendar_id TEXT NOT NULL,
        url TEXT NOT NULL,
        poll_interval_seconds INTEGER NOT NULL CHECK (poll_interval_seconds BETWEEN 1 AND 86400),
        enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
        next_attempt_at TEXT,
        PRIMARY KEY (namespace, calendar_id),
        FOREIGN KEY (namespace, calendar_id)
          REFERENCES ${sql(ownersTable)}(namespace, calendar_id) ON DELETE CASCADE
      )
    `;
    yield* sql`
      CREATE INDEX ${sql("fridgedoor_ics_subscriptions_due_idx")}
      ON ${subscriptions}(namespace, next_attempt_at) WHERE enabled = 1
    `;
  }),
  "3_google_accounts": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const accounts = sql(googleAccountsTable);
    const calendars = sql(googleCalendarsTable);

    yield* sql`
      CREATE TABLE ${accounts} (
        namespace TEXT NOT NULL,
        id TEXT NOT NULL,
        email TEXT,
        refresh_token TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (namespace, id)
      )
    `;
    yield* sql`
      CREATE UNIQUE INDEX ${sql("fridgedoor_google_accounts_email_idx")}
      ON ${accounts}(namespace, email)
    `;
    yield* sql`
      CREATE TABLE ${calendars} (
        namespace TEXT NOT NULL,
        calendar_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        google_calendar_id TEXT NOT NULL,
        poll_interval_seconds INTEGER NOT NULL CHECK (poll_interval_seconds BETWEEN 1 AND 86400),
        enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
        next_attempt_at TEXT,
        PRIMARY KEY (namespace, calendar_id),
        FOREIGN KEY (namespace, calendar_id)
          REFERENCES ${sql(ownersTable)}(namespace, calendar_id) ON DELETE CASCADE,
        FOREIGN KEY (namespace, account_id)
          REFERENCES ${accounts}(namespace, id) ON DELETE CASCADE
      )
    `;
    yield* sql`
      CREATE INDEX ${sql("fridgedoor_google_calendars_due_idx")}
      ON ${calendars}(namespace, next_attempt_at) WHERE enabled = 1
    `;
    yield* sql`
      CREATE INDEX ${sql("fridgedoor_google_calendars_account_idx")}
      ON ${calendars}(namespace, account_id)
    `;
  }),
  "4_caldav_accounts": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const accounts = sql(caldavAccountsTable);
    const calendars = sql(caldavCalendarsTable);

    yield* sql`
      CREATE TABLE ${accounts} (
        namespace TEXT NOT NULL,
        id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('icloud', 'generic')),
        base_url TEXT NOT NULL,
        username TEXT NOT NULL,
        password TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (namespace, id),
        UNIQUE (namespace, base_url, username)
      )
    `;
    yield* sql`
      CREATE TABLE ${calendars} (
        namespace TEXT NOT NULL,
        calendar_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        href TEXT NOT NULL,
        supported_sync INTEGER NOT NULL CHECK (supported_sync IN (0, 1)),
        poll_interval_seconds INTEGER NOT NULL CHECK (poll_interval_seconds BETWEEN 1 AND 86400),
        enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
        next_attempt_at TEXT,
        PRIMARY KEY (namespace, calendar_id),
        FOREIGN KEY (namespace, calendar_id)
          REFERENCES ${sql(ownersTable)}(namespace, calendar_id) ON DELETE CASCADE,
        FOREIGN KEY (namespace, account_id)
          REFERENCES ${accounts}(namespace, id) ON DELETE CASCADE
      )
    `;
    yield* sql`
      CREATE INDEX ${sql("fridgedoor_caldav_calendars_due_idx")}
      ON ${calendars}(namespace, next_attempt_at) WHERE enabled = 1
    `;
    yield* sql`
      CREATE INDEX ${sql("fridgedoor_caldav_calendars_account_idx")}
      ON ${calendars}(namespace, account_id)
    `;
  }),
};
