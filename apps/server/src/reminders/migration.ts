import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const reminderSettingsTable = "fridgedoor_reminder_settings";

export const reminderActionsTable = "fridgedoor_reminder_actions";

export const reminderReceiptsTable = "fridgedoor_reminder_receipts";

export const migrateReminders = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const settings = sql(reminderSettingsTable);
  const receipts = sql(reminderReceiptsTable);

  yield* sql`CREATE TABLE ${settings} (
    id TEXT NOT NULL PRIMARY KEY,
    version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 2147483647),
    options TEXT NOT NULL
  )`;

  yield* sql`CREATE TABLE ${receipts} (
    display_id TEXT NOT NULL REFERENCES ${settings}(id) ON DELETE CASCADE,
    operation_id TEXT NOT NULL,
    reminder_id TEXT NOT NULL,
    previous_version TEXT,
    display_time_zone TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('snooze', 'dismiss')),
    snoozed_until TEXT,
    PRIMARY KEY (display_id, operation_id)
  )`;

  yield* sql`CREATE TABLE ${sql(reminderActionsTable)} (
    display_id TEXT NOT NULL,
    reminder_id TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    PRIMARY KEY (display_id, reminder_id),
    FOREIGN KEY (display_id, operation_id)
      REFERENCES ${receipts}(display_id, operation_id) ON DELETE CASCADE
  )`;
});
