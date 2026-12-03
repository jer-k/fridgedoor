import { Effect, Schema } from "effect";
import { Migrator, SqlClient } from "effect/sql";

/** Select an isolated table namespace and migration history. The default prefix is calendar_. */
export interface CalendarSqlOptions {
  readonly tablePrefix?: string;
}

/** SQL namespace prefix of up to 32 lowercase letters, digits or underscores, starting with a letter. */
export const TablePrefix = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,31}$/));

/** The configured calendar table prefix is outside the supported identifier syntax. */
export class InvalidTablePrefix extends Schema.TaggedError<
  InvalidTablePrefix,
  { readonly brand: unique symbol }
>()("InvalidTablePrefix", { prefix: Schema.String }) {}

/** Derive calendar table, migration and index names after validating the prefix. */
export const calendarTables = Effect.fn(function* (options: CalendarSqlOptions = {}) {
  const prefix = options.tablePrefix ?? "calendar_";

  if (!Schema.is(TablePrefix)(prefix)) return yield* new InvalidTablePrefix({ prefix });

  return {
    calendars: prefix + "calendars",
    events: prefix + "events",
    overrides: prefix + "overrides",
    syncState: prefix + "sync_state",
    remoteEvents: prefix + "remote_events",
    migrations: prefix + "migrations",
    rangeIndex: prefix + "event_range_idx",
    overrideRangeIndex: prefix + "override_range_idx",
    remoteSeriesIndex: prefix + "remote_series_idx",
  };
});

/** Apply pending calendar migrations through SqlClient using the selected namespace’s own migration history. */
export const migrateCalendar = Effect.fn(function* (options: CalendarSqlOptions = {}) {
  const names = yield* calendarTables(options);
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const migrate = Migrator.make({});

  return yield* migrate({
    table: names.migrations,
    loader: Migrator.fromRecord({
      "1_calendar_store": Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const calendars = sql(names.calendars);
        const events = sql(names.events);
        const overrides = sql(names.overrides);

        yield* sql`
          CREATE TABLE ${calendars} (
            id TEXT NOT NULL PRIMARY KEY,
            data TEXT NOT NULL,
            version TEXT NOT NULL
          )
        `;
        yield* sql`
          CREATE TABLE ${events} (
            calendar_id TEXT NOT NULL REFERENCES ${calendars}(id) ON DELETE CASCADE,
            uid TEXT NOT NULL,
            start_bound BIGINT NOT NULL,
            end_bound BIGINT,
            data TEXT NOT NULL,
            version TEXT NOT NULL,
            PRIMARY KEY (calendar_id, uid)
          )
        `;
        yield* sql`
          CREATE INDEX ${sql(names.rangeIndex)} ON ${events}(calendar_id, start_bound, end_bound)
        `;
        yield* sql`
          CREATE TABLE ${overrides} (
            calendar_id TEXT NOT NULL,
            uid TEXT NOT NULL,
            recurrence_key TEXT NOT NULL,
            start_bound BIGINT,
            end_bound BIGINT,
            data TEXT NOT NULL,
            PRIMARY KEY (calendar_id, uid, recurrence_key),
            FOREIGN KEY (calendar_id, uid) REFERENCES ${events}(calendar_id, uid) ON DELETE CASCADE
          )
        `;
        yield* sql`
          CREATE INDEX ${sql(names.overrideRangeIndex)}
          ON ${overrides}(end_bound, start_bound, calendar_id, uid)
          WHERE end_bound IS NOT NULL
        `;
        yield* sql`
          CREATE TABLE ${sql(names.syncState)} (
            calendar_id TEXT NOT NULL PRIMARY KEY REFERENCES ${calendars}(id) ON DELETE CASCADE,
            cursor TEXT,
            etag TEXT,
            last_sync_at TEXT,
            version TEXT NOT NULL
          )
        `;
      }),
      "2_feed_sync_state": Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const sync = sql(names.syncState);

        yield* sql`ALTER TABLE ${sync} ADD COLUMN last_modified TEXT`;
        yield* sql`ALTER TABLE ${sync} ADD COLUMN effective_url TEXT`;
        yield* sql`ALTER TABLE ${sync} ADD COLUMN last_error TEXT`;
        yield* sql`ALTER TABLE ${sync} ADD COLUMN failure_count INTEGER NOT NULL DEFAULT 0`;
      }),
      "3_remote_events": Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const remote = sql(names.remoteEvents);

        yield* sql`
          CREATE TABLE ${remote} (
            calendar_id TEXT NOT NULL REFERENCES ${sql(names.calendars)}(id) ON DELETE CASCADE,
            remote_id TEXT NOT NULL,
            series_id TEXT NOT NULL,
            uid TEXT,
            recurrence_key TEXT,
            etag TEXT,
            data TEXT NOT NULL,
            PRIMARY KEY (calendar_id, remote_id)
          )
        `;
        yield* sql`
          CREATE INDEX ${sql(names.remoteSeriesIndex)} ON ${remote}(calendar_id, series_id)
        `;
      }),
    }),
  }).pipe(Effect.provideService(SqlClient.SqlClient, sql));
});
