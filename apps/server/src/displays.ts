import { CalendarStore } from "@fridgedoor/calendar/sql";
import { Conflict } from "@fridgedoor/domain/calendar";
import {
  defaultDisplayDetails,
  type DisplayDetails,
  type DisplayPreferences,
  type DisplayWrite,
} from "@fridgedoor/domain/displays";
import { DatabaseUnavailable } from "@fridgedoor/domain/health";
import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { displaysTable } from "./migrations/index.ts";

interface DisplayRow extends Omit<typeof DisplayPreferences.Type, "wallIdleReturn"> {
  readonly wall_idle_return: number;
}

function preferences({ wall_idle_return, ...row }: DisplayRow): typeof DisplayPreferences.Type {
  return { ...row, wallIdleReturn: wall_idle_return === 1 };
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const calendar = yield* CalendarStore;
  const table = sql(displaysTable);

  const get = Effect.fnUntraced(
    function* (id: string) {
      const [row] = yield* sql<DisplayRow>`
      SELECT id, version, launch, density, wall_idle_return FROM ${table} WHERE id = ${id}
    `;

      return row === undefined ? { id, version: 0, ...defaultDisplayDetails } : preferences(row);
    },
    Effect.mapError(() => new DatabaseUnavailable()),
  );

  const write = Effect.fnUntraced(
    function* (
      id: string,
      version: number,
      { launch, density, wallIdleReturn }: typeof DisplayDetails.Type,
    ) {
      const idle = wallIdleReturn ? 1 : 0;

      const rows =
        version === 0
          ? yield* sql<DisplayRow>`
            INSERT INTO ${table} (id, version, launch, density, wall_idle_return)
            VALUES (${id}, 1, ${launch}, ${density}, ${idle})
            ON CONFLICT (id) DO NOTHING
            RETURNING id, version, launch, density, wall_idle_return
          `
          : yield* sql<DisplayRow>`
            UPDATE ${table}
            SET version = version + 1, launch = ${launch}, density = ${density}, wall_idle_return = ${idle}
            WHERE id = ${id} AND version = ${version}
              AND (launch <> ${launch} OR density <> ${density} OR wall_idle_return <> ${idle})
            RETURNING id, version, launch, density, wall_idle_return
          `;

      const [row] = rows;

      if (row !== undefined) yield* calendar.notifyChange;

      return row;
    },
    sql.withTransaction,
    Effect.mapError(() => new DatabaseUnavailable()),
  );

  const update = Effect.fnUntraced(function* (
    id: string,
    { version, ...details }: typeof DisplayWrite.Type,
  ) {
    const row = yield* write(id, version, details);

    if (row !== undefined) return preferences(row);

    const current = yield* get(id);

    if (
      current.version > 0 &&
      (version === current.version || version === current.version - 1) &&
      current.launch === details.launch &&
      current.density === details.density &&
      current.wallIdleReturn === details.wallIdleReturn
    )
      return current;

    return yield* new Conflict({ id });
  });

  return { get, update };
});

export class DisplayStore extends Context.Service<DisplayStore, Effect.Success<typeof make>>()(
  "fridgedoor/DisplayStore",
) {
  static readonly layer = Layer.effect(this, make);
}
