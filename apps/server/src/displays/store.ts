import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import {
  defaultDisplayDetails,
  type DisplayDetails,
  type DisplayPreferences,
  type DisplayWrite,
} from "@fridgedoor/domain/displays";
import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { displaysTable } from "../migrations/index.ts";
import { HouseholdChanges } from "../changes/household-changes.ts";

interface DisplayRow extends Omit<typeof DisplayPreferences.Type, "wallIdleReturn"> {
  readonly wall_idle_return: number;
}

function preferences({ wall_idle_return, ...row }: DisplayRow): typeof DisplayPreferences.Type {
  return { ...row, wallIdleReturn: wall_idle_return === 1 };
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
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
            WHERE id = ${id} AND version = ${version} AND version < 2147483647
              AND (launch <> ${launch} OR density <> ${density} OR wall_idle_return <> ${idle})
            RETURNING id, version, launch, density, wall_idle_return
          `;

      const [row] = rows;

      if (row !== undefined) yield* notify;

      return row;
    },
    Effect.mapError(() => new DatabaseUnavailable()),
  );

  const save = Effect.fnUntraced(function* (
    id: string,
    { version, ...details }: typeof DisplayWrite.Type,
    allowReplay: boolean,
  ) {
    const row = yield* write(id, version, details);

    if (row !== undefined) return preferences(row);

    const current = yield* get(id);

    if (
      current.version > 0 &&
      (version === current.version || (allowReplay && version === current.version - 1)) &&
      current.launch === details.launch &&
      current.density === details.density &&
      current.wallIdleReturn === details.wallIdleReturn
    )
      return current;

    return yield* new Conflict({ id });
  });

  const update = (id: string, input: typeof DisplayWrite.Type) =>
    save(id, input, true).pipe(
      sql.withTransaction,
      Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
    );

  const updateReviewed = (id: string, input: typeof DisplayWrite.Type) => save(id, input, false);

  return { get, update, updateReviewed };
});

export class DisplayStore extends Context.Service<DisplayStore, Effect.Success<typeof make>>()(
  "@fridgedoor/server/DisplayStore",
) {
  static readonly layer = Layer.effect(this, make);
}
