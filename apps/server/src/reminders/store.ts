import { selectIds } from "@fridgedoor/calendar/sql";
import {
  defaultReminderOptions,
  ReminderOptions,
  type ReminderAction,
  type ReminderActionWrite,
  type ReminderSettingsWrite,
} from "@fridgedoor/domain/reminders";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Clock, Context, Effect, Layer, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { reminderActionsTable, reminderReceiptsTable, reminderSettingsTable } from "./migration.ts";

type SettingsWrite = typeof ReminderSettingsWrite.Type;

type ActionWrite = typeof ReminderActionWrite.Type;

interface SettingsRow {
  readonly version: number;
  readonly options: string;
}

interface ReceiptRow {
  readonly reminder_id: string;
  readonly operation_id: string;
  readonly previous_version: string | null;
  readonly display_time_zone: string;
  readonly action: ActionWrite["action"];
  readonly snoozed_until: string | null;
}

const decodeOptions = Schema.decodeSync(Schema.fromJsonString(ReminderOptions));

const encodeOptions = Schema.encodeSync(Schema.fromJsonString(ReminderOptions));

const receipt = (row: ReceiptRow): typeof ReminderAction.Type => ({
  reminderId: row.reminder_id,
  version: row.operation_id,
  action: row.action,
  snoozedUntil: row.snoozed_until,
});

const make = Effect.gen(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const { notify } = yield* HouseholdChanges;
  const settings = sql(reminderSettingsTable);
  const actions = sql(reminderActionsTable);
  const receipts = sql(reminderReceiptsTable);

  const getSettings = Effect.fnUntraced(
    function* (id: string, lock = false) {
      const clause = lock
        ? sql.onDialectOrElse({ pg: () => sql`FOR UPDATE`, orElse: () => sql`` })
        : sql``;

      const [row] =
        yield* sql<SettingsRow>`SELECT version, options FROM ${settings} WHERE id = ${id} ${clause}`;

      return row === undefined
        ? { id, version: 0, ...defaultReminderOptions }
        : { id, version: row.version, ...decodeOptions(row.options) };
    },
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  const updateSettings = Effect.fnUntraced(
    function* (id: string, { version, quietExceptions, ...options }: SettingsWrite) {
      const observed = yield* getSettings(id, true);

      const encoded = encodeOptions({
        ...options,
        quietExceptions: quietExceptions ?? observed.quietExceptions,
      });

      const { id: observedId, version: observedVersion, ...previous } = observed;
      const canonical = encodeOptions(previous);

      if (
        observed.version > 0 &&
        (version === observed.version || version === observed.version - 1) &&
        canonical === encoded
      )
        return { id: observedId, version: observedVersion, ...previous };

      const [row] =
        version === 0
          ? yield* sql<SettingsRow>`
          INSERT INTO ${settings} (id, version, options) VALUES (${id}, 1, ${encoded})
          ON CONFLICT (id) DO NOTHING RETURNING version, options
        `
          : yield* sql<SettingsRow>`
          UPDATE ${settings} SET version = version + 1, options = ${encoded}
          WHERE id = ${id} AND version = ${version} AND version < 2147483647
          RETURNING version, options
        `;

      if (row !== undefined) {
        yield* notify;

        return { id, version: row.version, ...decodeOptions(row.options) };
      }

      const { id: currentId, version: currentVersion, ...current } = yield* getSettings(id);

      if (
        currentVersion > 0 &&
        (version === currentVersion || version === currentVersion - 1) &&
        encodeOptions(current) === encoded
      )
        return { id: currentId, version: currentVersion, ...current };

      return yield* new Conflict({ id });
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  const states = (id: string, keys: ReadonlyArray<string>) =>
    sql<ReceiptRow>`
    SELECT r.* FROM ${actions} a
    JOIN ${receipts} r ON a.display_id = r.display_id AND a.operation_id = r.operation_id
    WHERE a.display_id = ${id} AND a.reminder_id IN (${selectIds(sql, keys)})
  `.pipe(Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())));

  const findReplay = Effect.fnUntraced(
    function* (id: string, reminderId: string, timeZone: string, request: ActionWrite) {
      const [row] = yield* sql<ReceiptRow>`
      SELECT * FROM ${receipts} WHERE display_id = ${id} AND operation_id = ${request.operationId}
    `;

      if (row === undefined) return undefined;

      if (
        row.reminder_id !== reminderId ||
        row.action !== request.action ||
        row.previous_version !== request.version ||
        row.display_time_zone !== timeZone
      )
        return yield* new Conflict({ id: reminderId });

      return receipt(row);
    },
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  const setAction = Effect.fnUntraced(
    function* (
      id: string,
      reminderId: string,
      timeZone: string,
      settingsVersion: number,
      request: ActionWrite,
    ) {
      const settings = yield* getSettings(id, true);
      const replay = yield* findReplay(id, reminderId, timeZone, request);

      if (replay !== undefined) return replay;

      if (!settings.enabled || settings.version !== settingsVersion) {
        return yield* new Conflict({ id: reminderId });
      }

      const [state] = yield* states(id, [reminderId]);

      if ((state?.operation_id ?? null) !== request.version) {
        return yield* new Conflict({ id: reminderId });
      }

      const now = Temporal.Instant.fromEpochMilliseconds(yield* Clock.currentTimeMillis);
      const { action, operationId, version } = request;
      const snoozedUntil = action === "snooze" ? now.add({ minutes: 10 }).toString() : null;

      yield* sql`
      INSERT INTO ${receipts} (display_id, operation_id, reminder_id, previous_version, display_time_zone, action, snoozed_until)
      VALUES (${id}, ${operationId}, ${reminderId}, ${version}, ${timeZone}, ${action}, ${snoozedUntil})
    `;

      yield* sql`
      INSERT INTO ${actions} (display_id, reminder_id, operation_id)
      VALUES (${id}, ${reminderId}, ${operationId})
      ON CONFLICT (display_id, reminder_id) DO UPDATE SET operation_id = excluded.operation_id
    `;

      yield* notify;

      return { reminderId, version: operationId, action, snoozedUntil };
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  return { getSettings, updateSettings, states, findReplay, setAction };
});

export class ReminderStore extends Context.Service<ReminderStore, Effect.Success<typeof make>>()(
  "@fridgedoor/server/ReminderStore",
) {
  static readonly layer = Layer.effect(this, make);
}
