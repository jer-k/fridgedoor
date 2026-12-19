import {
  defaultDisplayAppearance,
  type DisplayAppearance,
  type DisplayAppearanceWrite,
} from "@fridgedoor/domain/displays";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { displayAppearancesTable } from "../migrations/index.ts";

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
  const table = sql(displayAppearancesTable);

  const get = Effect.fnUntraced(
    function* (id: string) {
      const [row] = yield* sql<typeof DisplayAppearance.Type>`
        SELECT id, version, color_scheme AS "colorScheme", palette FROM ${table} WHERE id = ${id}
      `;

      return row ?? { id, version: 0, ...defaultDisplayAppearance };
    },
    Effect.mapError(() => new DatabaseUnavailable()),
  );

  const update = Effect.fnUntraced(
    function* (id: string, { colorScheme, palette, version }: typeof DisplayAppearanceWrite.Type) {
      const [row] =
        version === 0
          ? yield* sql<typeof DisplayAppearance.Type>`
              INSERT INTO ${table} (id, version, color_scheme, palette)
              VALUES (${id}, 1, ${colorScheme}, ${palette})
              ON CONFLICT (id) DO NOTHING
              RETURNING id, version, color_scheme AS "colorScheme", palette
            `
          : yield* sql<typeof DisplayAppearance.Type>`
              UPDATE ${table}
              SET version = version + 1, color_scheme = ${colorScheme}, palette = ${palette}
              WHERE id = ${id} AND version = ${version} AND version < 2147483647
                AND (color_scheme <> ${colorScheme} OR palette <> ${palette})
              RETURNING id, version, color_scheme AS "colorScheme", palette
            `;

      if (row !== undefined) {
        yield* notify;

        return row;
      }

      const current = yield* get(id);

      if (
        current.version > 0 &&
        (version === current.version || version === current.version - 1) &&
        current.colorScheme === colorScheme &&
        current.palette === palette
      )
        return current;

      return yield* new Conflict({ id });
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  return { get, update };
});

export class DisplayAppearanceStore extends Context.Service<
  DisplayAppearanceStore,
  Effect.Success<typeof make>
>()("@fridgedoor/server/DisplayAppearanceStore") {
  static readonly layer = Layer.effect(this, make);
}
