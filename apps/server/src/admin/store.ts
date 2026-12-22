import type { AdminHousehold } from "@fridgedoor/domain/admin";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { householdTable } from "../migrations/index.ts";

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const table = sql(householdTable);
  const { notify } = yield* HouseholdChanges;

  const get = Effect.gen(function* () {
    const [row] =
      yield* sql<AdminHousehold>`SELECT name, version FROM ${table} WHERE singleton = 1`;

    return row ?? (yield* new DatabaseUnavailable());
  }).pipe(Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())));

  const update = Effect.fnUntraced(
    function* ({ name, version }: { readonly name: string; readonly version: number }) {
      const [saved] = yield* sql<AdminHousehold>`
        UPDATE ${table} SET name = ${name}, version = version + 1
        WHERE singleton = 1 AND version = ${version} AND version < 2147483647
          AND (name IS NULL OR name <> ${name})
        RETURNING name, version
      `;

      if (saved !== undefined) {
        yield* notify;

        return saved;
      }

      const current = yield* get;

      if (current.name === name && (current.version === version || current.version === version + 1))
        return current;

      return yield* new Conflict({ id: "household" });
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  return { get, update };
});

export class AdminStore extends Context.Service<AdminStore, Effect.Success<typeof make>>()(
  "@fridgedoor/server/AdminStore",
) {
  static readonly layer = Layer.effect(this, make);
}
