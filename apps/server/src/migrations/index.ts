import { migratePhotos } from "../photos/migration.ts";
import { migrateDisplayPairing } from "../displays/pairing-migration.ts";
import { TaskViewDetails } from "@fridgedoor/domain/tasks";
import { Effect, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { migrateAnnouncements } from "../announcements/migration.ts";
import { migrateWeekGroceriesReceipts } from "../dinners/groceries-migration.ts";
import { migrateDisplayScreensavers } from "../displays/screensaver-migration.ts";
import { migrateReminders } from "../reminders/migration.ts";
import { migrateAllowances } from "../allowances/migration.ts";
import { migrateRewards } from "../rewards/migration.ts";
import { migrateKitchenTimers } from "./kitchen-timers.ts";
import { migrateListAisles } from "./list-aisles.ts";
import { migrateLists, migrateListTemplates } from "./lists.ts";

export const householdTable = "fridgedoor_household";

export const householdTimeZoneTable = "fridgedoor_household_time_zone";

export const membersTable = "fridgedoor_members";

export const ownersTable = "fridgedoor_calendar_owners";

export const subscriptionsTable = "fridgedoor_ics_subscriptions";

export const googleAccountsTable = "fridgedoor_google_accounts";

export const googleCalendarsTable = "fridgedoor_google_calendars";

export const caldavAccountsTable = "fridgedoor_caldav_accounts";

export const caldavCalendarsTable = "fridgedoor_caldav_calendars";

export const tasksTable = "fridgedoor_tasks";

export const taskAssigneesTable = "fridgedoor_task_assignees";

export const taskCompletionsTable = "fridgedoor_task_completions";

export const taskOnceSlotRevisionsTable = "fridgedoor_task_once_slot_revisions";

export const taskSlotRevisionsTable = "fridgedoor_task_slot_revisions";

export const taskRecognitionTable = "fridgedoor_task_recognition";

export const taskViewsTable = "fridgedoor_task_views";

export const demoInitializationTable = "fridgedoor_demo_initialization";

export const mealsTable = "fridgedoor_meals";

export const dinnersTable = "fridgedoor_dinners";

export const displaysTable = "fridgedoor_displays";

export const countdownsTable = "fridgedoor_countdowns";

export const nightSchedulesTable = "fridgedoor_display_night_schedules";

export const todayLayoutsTable = "fridgedoor_display_today_layouts";

export const displayAppearancesTable = "fridgedoor_display_appearances";

export const weatherSettingsTable = "fridgedoor_weather_settings";

export const eventReminderExceptionsTable = "fridgedoor_event_reminder_exceptions";

export const eventTravelTable = "fridgedoor_event_travel";

export const departurePreparationTable = "fridgedoor_departure_preparation";

export const departurePreparationLinksTable = "fridgedoor_departure_preparation_links";

const presetFilter = {
  members: null,
  includeUnassigned: true,
  partsOfDay: null,
  showCompleted: true,
  showSkipped: true,
};

const presetViews = [
  {
    id: "by-person",
    name: "By person",
    groupBy: "member",
    layout: "columns",
    position: 0,
    filter: presetFilter,
    sort: "manual",
    range: "today",
  },
  {
    id: "by-time-of-day",
    name: "By time of day",
    groupBy: "partOfDay",
    layout: "list",
    position: 1,
    filter: presetFilter,
    sort: "manual",
    range: "today",
  },
] as const satisfies ReadonlyArray<{ id: string } & typeof TaskViewDetails.Encoded>;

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
  "5_tasks": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const tasks = sql(tasksTable);
    const assignees = sql(taskAssigneesTable);
    const completions = sql(taskCompletionsTable);
    const views = sql(taskViewsTable);

    yield* sql`
      CREATE TABLE ${tasks} (
        id TEXT NOT NULL PRIMARY KEY,
        data TEXT NOT NULL,
        version TEXT NOT NULL
      )
    `;

    yield* sql`
      CREATE TABLE ${assignees} (
        task_id TEXT NOT NULL REFERENCES ${tasks}(id) ON DELETE CASCADE,
        member_id TEXT NOT NULL REFERENCES ${sql(membersTable)}(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        PRIMARY KEY (task_id, member_id)
      )
    `;

    yield* sql`
      CREATE INDEX ${sql("fridgedoor_task_assignees_member_idx")}
      ON ${assignees} (member_id, task_id)
    `;

    yield* sql`
      CREATE TABLE ${completions} (
        task_id TEXT NOT NULL REFERENCES ${tasks}(id) ON DELETE CASCADE,
        occurrence_key TEXT NOT NULL,
        part_of_day TEXT NOT NULL CHECK (part_of_day IN ('', 'morning', 'afternoon', 'evening')),
        slot TEXT NOT NULL,
        completed_by TEXT,
        status TEXT NOT NULL CHECK (status IN ('done', 'skipped')),
        at TEXT NOT NULL,
        at_ms BIGINT NOT NULL,
        local_day TEXT NOT NULL,
        PRIMARY KEY (task_id, occurrence_key, part_of_day, slot)
      )
    `;

    yield* sql`
      CREATE INDEX ${sql("fridgedoor_task_completions_at_idx")}
      ON ${completions} (task_id, at_ms)
    `;

    yield* sql`
      CREATE TABLE ${views} (
        id TEXT NOT NULL PRIMARY KEY,
        data TEXT NOT NULL,
        version TEXT NOT NULL
      )
    `;

    for (const { id, ...details } of presetViews) {
      yield* sql`INSERT INTO ${views} (id, data, version)
        VALUES (${id}, ${JSON.stringify(details)}, 'initial')`;
    }
  }),
  "6_demo_initialization": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`CREATE TABLE ${sql(demoInitializationTable)} (
      id INTEGER NOT NULL PRIMARY KEY CHECK (id = 1)
    )`;
  }),
  "7_settled_task_views": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const views = sql(taskViewsTable);
    const data = Schema.fromJsonString(TaskViewDetails);
    const rows = yield* sql<{ id: string; data: string }>`SELECT id, data FROM ${views}`;

    for (const row of rows) {
      const details = yield* Schema.decodeEffect(data)(row.data);
      const encoded = yield* Schema.encodeEffect(data)(details);
      yield* sql`UPDATE ${views} SET data = ${encoded} WHERE id = ${row.id}`;
    }
  }),
  "8_task_cycle_finish": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`ALTER TABLE ${sql(taskCompletionsTable)}
      ADD COLUMN cycle_finished INTEGER NOT NULL DEFAULT 0 CHECK (cycle_finished IN (0, 1))`;
  }),
  "9_lists": migrateLists,
  "10_dinners_and_meals": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const meals = sql(mealsTable);

    yield* sql`CREATE TABLE ${meals} (
      id TEXT NOT NULL PRIMARY KEY,
      data TEXT NOT NULL,
      version TEXT NOT NULL,
      previous_version TEXT
    )`;

    yield* sql`CREATE TABLE ${sql(dinnersTable)} (
      date TEXT NOT NULL PRIMARY KEY,
      text TEXT,
      meal_id TEXT REFERENCES ${meals}(id),
      version TEXT NOT NULL,
      previous_version TEXT,
      CHECK (text IS NULL OR meal_id IS NULL)
    )`;
  }),
  "11_displays": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`CREATE TABLE ${sql(displaysTable)} (
      id TEXT NOT NULL PRIMARY KEY,
      version INTEGER NOT NULL CHECK (version > 0),
      launch TEXT NOT NULL CHECK (launch IN ('today', 'calendar', 'tasks')),
      density TEXT NOT NULL CHECK (density IN ('standard', 'wall')),
      wall_idle_return INTEGER NOT NULL CHECK (wall_idle_return IN (0, 1))
    )`;
  }),
  "12_countdowns": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`CREATE TABLE ${sql(countdownsTable)} (
      id TEXT NOT NULL PRIMARY KEY,
      version TEXT NOT NULL,
      name TEXT,
      date TEXT,
      original_name TEXT,
      original_date TEXT,
      previous_version TEXT,
      CHECK (
        (name IS NOT NULL AND date IS NOT NULL AND original_name IS NOT NULL AND original_date IS NOT NULL)
        OR (name IS NULL AND date IS NULL AND original_name IS NULL AND original_date IS NULL AND previous_version IS NULL)
      )
    )`;
  }),
  "13_display_night_schedules": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`CREATE TABLE ${sql(nightSchedulesTable)} (
      id TEXT NOT NULL PRIMARY KEY,
      version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 2147483647),
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      CHECK (start_time <> end_time)
    )`;
  }),
  "14_list_templates": migrateListTemplates,
  "15_task_recognition": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const completions = sql(taskCompletionsTable);
    const members = sql(membersTable);
    const recognition = sql(taskRecognitionTable);

    yield* sql`CREATE TABLE ${recognition} (
      task_id TEXT NOT NULL,
      occurrence_key TEXT NOT NULL,
      part_of_day TEXT NOT NULL,
      member_id TEXT NOT NULL REFERENCES ${members}(id) ON DELETE CASCADE CHECK (member_id <> ''),
      completion_version TEXT NOT NULL,
      recognition_version TEXT NOT NULL,
      previous_recognition_version TEXT,
      starred_at TEXT,
      PRIMARY KEY (task_id, occurrence_key, part_of_day, member_id),
      FOREIGN KEY (task_id, occurrence_key, part_of_day, member_id)
        REFERENCES ${completions}(task_id, occurrence_key, part_of_day, slot) ON DELETE CASCADE
    )`;

    yield* sql`CREATE INDEX ${sql("fridgedoor_task_recognition_member_idx")}
      ON ${recognition}(member_id)`;
  }),
  "16_weather_settings": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const settings = sql(weatherSettingsTable);

    yield* sql`CREATE TABLE ${settings} (
      id INTEGER NOT NULL PRIMARY KEY CHECK (id = 1),
      version INTEGER NOT NULL CHECK (version BETWEEN 0 AND 2147483647),
      unit TEXT NOT NULL CHECK (unit IN ('celsius', 'fahrenheit')),
      latitude_tenths INTEGER,
      longitude_tenths INTEGER,
      CHECK (
        (latitude_tenths IS NULL AND longitude_tenths IS NULL)
        OR (latitude_tenths IS NOT NULL AND longitude_tenths IS NOT NULL
          AND latitude_tenths BETWEEN -900 AND 900 AND longitude_tenths BETWEEN -1800 AND 1800)
      )
    )`;

    yield* sql`INSERT INTO ${settings} (id, version, unit) VALUES (1, 0, 'celsius')`;
  }),
  "17_event_travel": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`CREATE TABLE ${sql(eventTravelTable)} (
      namespace TEXT NOT NULL,
      calendar_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      travel_minutes INTEGER CHECK (travel_minutes BETWEEN 1 AND 1440),
      version TEXT NOT NULL,
      previous_version TEXT,
      PRIMARY KEY (namespace, calendar_id, uid)
    )`;
  }),
  "18_departure_preparation": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const plans = sql(departurePreparationTable);
    const links = sql(departurePreparationLinksTable);

    yield* sql`CREATE TABLE ${plans} (
      namespace TEXT NOT NULL,
      calendar_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      event_version TEXT NOT NULL,
      travel_version TEXT NOT NULL,
      departure_ms BIGINT NOT NULL,
      version TEXT NOT NULL,
      previous_version TEXT,
      last_change TEXT NOT NULL,
      last_link_id TEXT NOT NULL,
      PRIMARY KEY (namespace, calendar_id, uid),
      FOREIGN KEY (namespace, calendar_id, uid)
        REFERENCES ${sql(eventTravelTable)}(namespace, calendar_id, uid) ON DELETE CASCADE
    )`;

    yield* sql`CREATE INDEX ${sql("fridgedoor_departure_preparation_range_idx")}
      ON ${plans}(namespace, departure_ms)`;

    yield* sql`CREATE TABLE ${links} (
      id TEXT NOT NULL PRIMARY KEY,
      namespace TEXT NOT NULL,
      calendar_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      task_id TEXT NOT NULL REFERENCES ${sql(tasksTable)}(id) ON DELETE CASCADE,
      task_version TEXT NOT NULL,
      part_of_day TEXT NOT NULL CHECK (part_of_day IN ('', 'morning', 'afternoon', 'evening')),
      member_id TEXT NOT NULL REFERENCES ${sql(membersTable)}(id) ON DELETE CASCADE,
      member_version TEXT NOT NULL,
      FOREIGN KEY (namespace, calendar_id, uid)
        REFERENCES ${plans}(namespace, calendar_id, uid) ON DELETE CASCADE
    )`;

    yield* sql`CREATE INDEX ${sql("fridgedoor_departure_preparation_links_event_idx")}
      ON ${links}(namespace, calendar_id, uid)`;
    yield* sql`CREATE INDEX ${sql("fridgedoor_departure_preparation_links_task_idx")}
      ON ${links}(task_id)`;
    yield* sql`CREATE INDEX ${sql("fridgedoor_departure_preparation_links_member_idx")}
      ON ${links}(member_id)`;
  }),
  "19_list_aisles": migrateListAisles,
  "20_kitchen_timers": migrateKitchenTimers,
  "21_task_once_slot_revisions": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`CREATE TABLE ${sql(taskOnceSlotRevisionsTable)} (
      task_id TEXT NOT NULL REFERENCES ${sql(tasksTable)}(id) ON DELETE CASCADE,
      part_of_day TEXT NOT NULL CHECK (part_of_day IN ('', 'morning', 'afternoon', 'evening')),
      member_id TEXT NOT NULL CHECK (member_id <> ''),
      version TEXT NOT NULL,
      operation_id TEXT,
      operation_request TEXT,
      PRIMARY KEY (task_id, part_of_day, member_id)
    )`;
  }),
  "22_task_slot_revisions": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`CREATE TABLE ${sql(taskSlotRevisionsTable)} (
      task_id TEXT NOT NULL REFERENCES ${sql(tasksTable)}(id) ON DELETE CASCADE,
      occurrence_key TEXT NOT NULL,
      part_of_day TEXT NOT NULL CHECK (part_of_day IN ('', 'morning', 'afternoon', 'evening')),
      slot TEXT NOT NULL,
      version TEXT NOT NULL,
      operation_id TEXT,
      operation_request TEXT,
      PRIMARY KEY (task_id, occurrence_key, part_of_day, slot)
    )`;
  }),
  "23_display_today_layouts": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`CREATE TABLE ${sql(todayLayoutsTable)} (
      id TEXT NOT NULL PRIMARY KEY,
      version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 2147483647),
      widgets TEXT NOT NULL
    )`;
  }),
  "24_announcements": migrateAnnouncements,

  "25_display_appearance": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`CREATE TABLE ${sql(displayAppearancesTable)} (
      id TEXT NOT NULL PRIMARY KEY,
      version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 2147483647),
      color_scheme TEXT NOT NULL CHECK (color_scheme IN ('system', 'light', 'dark')),
      palette TEXT NOT NULL CHECK (palette IN ('orchard', 'cider', 'plum', 'slate'))
    )`;
  }),
  "26_display_screensavers": migrateDisplayScreensavers,
  "27_week_groceries_receipts": migrateWeekGroceriesReceipts,
  "28_household_time_zone": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const table = sql(householdTimeZoneTable);

    yield* sql`CREATE TABLE ${table} (
      singleton INTEGER NOT NULL PRIMARY KEY CHECK (singleton = 1),
      time_zone TEXT,
      version INTEGER NOT NULL CHECK (version BETWEEN 0 AND 2147483647)
    )`;
    yield* sql`INSERT INTO ${table} (singleton, time_zone, version) VALUES (1, NULL, 0)`;
  }),
  "29_member_rewards": migrateRewards(membersTable),
  "30_reminders": migrateReminders,
  "31_task_incarnations": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const tasks = sql(tasksTable);
    yield* sql`ALTER TABLE ${tasks} ADD COLUMN incarnation TEXT`;
    yield* sql`UPDATE ${tasks} SET incarnation = 'existing:' || id`;
    yield* sql.onDialectOrElse({
      pg: () =>
        sql`ALTER TABLE ${tasks} ALTER COLUMN incarnation SET DEFAULT gen_random_uuid()::text`,
      orElse: () => sql`CREATE TRIGGER ${sql("fridgedoor_task_incarnation")}
        AFTER INSERT ON ${tasks} WHEN NEW.incarnation IS NULL
        BEGIN
          UPDATE ${tasks} SET incarnation = lower(hex(randomblob(16))) WHERE id = NEW.id;
        END`,
    });
  }),
  "32_allowances": migrateAllowances(membersTable, tasksTable),
  "33_household": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const table = sql(householdTable);
    yield* sql`CREATE TABLE ${table} (
      singleton INTEGER NOT NULL PRIMARY KEY CHECK (singleton = 1),
      name TEXT,
      version INTEGER NOT NULL CHECK (version BETWEEN 0 AND 2147483647)
    )`;
    yield* sql`INSERT INTO ${table} (singleton, name, version) VALUES (1, NULL, 0)`;
  }),
  "34_display_pairing": migrateDisplayPairing,
  "35_event_reminder_exceptions": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const table = sql(eventReminderExceptionsTable);

    yield* sql`CREATE TABLE ${table} (
      namespace TEXT NOT NULL,
      calendar_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      allowed BOOLEAN NOT NULL,
      version TEXT NOT NULL,
      previous_version TEXT,
      PRIMARY KEY (namespace, calendar_id, uid)
    )`;
    yield* sql`ALTER TABLE ${sql(tasksTable)} ADD COLUMN reminder_created_at TEXT`;
    yield* sql`CREATE INDEX ${sql("fridgedoor_active_event_reminder_exceptions")}
      ON ${table} (namespace) WHERE allowed`;
  }),
  "36_google_link_identity": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`ALTER TABLE ${sql(googleCalendarsTable)} ADD COLUMN link_id TEXT`;
  }),
  "37_google_write_access": Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const table = sql(googleCalendarsTable);
    yield* sql`ALTER TABLE ${table} ADD COLUMN write_account_revision TEXT`;

    const legacy = yield* sql<{ readonly namespace: string; readonly calendar_id: string }>`
      SELECT namespace, calendar_id FROM ${table} WHERE link_id IS NULL`;

    for (const row of legacy) {
      yield* sql`UPDATE ${table} SET link_id = ${SecureRandom.uuidV4Unsafe()}
        WHERE namespace = ${row.namespace} AND calendar_id = ${row.calendar_id} AND link_id IS NULL`;
    }
  }),
  "38_photo_library": migratePhotos,
};
