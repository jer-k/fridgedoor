import { CalendarStore } from "@fridgedoor/calendar/sql";
import { Conflict } from "@fridgedoor/domain/calendar";
import {
  defaultNightSchedule,
  type NightSchedule,
  type NightScheduleWrite,
} from "@fridgedoor/domain/displays";
import { DatabaseUnavailable } from "@fridgedoor/domain/health";
import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { nightSchedulesTable } from "./migrations/index.ts";

interface ScheduleRow {
  readonly id: string;
  readonly version: number;
  readonly enabled: number;
  readonly start_time: string;
  readonly end_time: string;
}

function schedule(row: ScheduleRow): typeof NightSchedule.Type {
  return {
    id: row.id,
    version: row.version,
    enabled: row.enabled === 1,
    start: row.start_time,
    end: row.end_time,
  };
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const calendar = yield* CalendarStore;
  const table = sql(nightSchedulesTable);

  const get = Effect.fnUntraced(
    function* (id: string) {
      const [row] = yield* sql<ScheduleRow>`
        SELECT id, version, enabled, start_time, end_time FROM ${table} WHERE id = ${id}
      `;

      return row === undefined ? { id, version: 0, ...defaultNightSchedule } : schedule(row);
    },
    Effect.mapError(() => new DatabaseUnavailable()),
  );

  const update = Effect.fnUntraced(
    function* (id: string, { enabled, start, end, version }: typeof NightScheduleWrite.Type) {
      const flag = enabled ? 1 : 0;

      const [row] =
        version === 0
          ? yield* sql<ScheduleRow>`
              INSERT INTO ${table} (id, version, enabled, start_time, end_time)
              VALUES (${id}, 1, ${flag}, ${start}, ${end})
              ON CONFLICT (id) DO NOTHING
              RETURNING id, version, enabled, start_time, end_time
            `
          : yield* sql<ScheduleRow>`
              UPDATE ${table}
              SET version = version + 1, enabled = ${flag}, start_time = ${start}, end_time = ${end}
              WHERE id = ${id} AND version = ${version} AND version < 2147483647
                AND (enabled <> ${flag} OR start_time <> ${start} OR end_time <> ${end})
              RETURNING id, version, enabled, start_time, end_time
            `;

      if (row !== undefined) {
        yield* calendar.notifyChange;

        return schedule(row);
      }

      const current = yield* get(id);

      if (
        current.version > 0 &&
        (version === current.version || version === current.version - 1) &&
        current.enabled === enabled &&
        current.start === start &&
        current.end === end
      )
        return current;

      return yield* new Conflict({ id });
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  return { get, update };
});

export class NightScheduleStore extends Context.Service<
  NightScheduleStore,
  Effect.Success<typeof make>
>()("fridgedoor/NightScheduleStore") {
  static readonly layer = Layer.effect(this, make);
}
