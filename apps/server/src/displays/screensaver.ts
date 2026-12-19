import {
  defaultDisplayScreensaver,
  type DisplayScreensaver,
  type DisplayScreensaverWrite,
} from "@fridgedoor/domain/displays";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { displayScreensaversTable } from "./screensaver-migration.ts";

interface ScreensaverRow extends Omit<typeof DisplayScreensaver.Type, "enabled"> {
  readonly enabled: number;
}

function screensaver(row: ScreensaverRow): typeof DisplayScreensaver.Type {
  return { ...row, enabled: row.enabled === 1 };
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
  const table = sql(displayScreensaversTable);
  const columns = sql`id, version, enabled, idle_seconds AS "idleSeconds", slide_seconds AS "slideSeconds"`;

  const get = Effect.fnUntraced(
    function* (id: string) {
      const [row] = yield* sql<ScreensaverRow>`SELECT ${columns} FROM ${table} WHERE id = ${id}`;

      return row === undefined
        ? { id, version: 0, ...defaultDisplayScreensaver }
        : screensaver(row);
    },
    Effect.mapError(() => new DatabaseUnavailable()),
  );

  const update = Effect.fnUntraced(
    function* (
      id: string,
      { version, enabled, idleSeconds, slideSeconds }: typeof DisplayScreensaverWrite.Type,
    ) {
      const flag = enabled ? 1 : 0;

      const [row] =
        version === 0
          ? yield* sql<ScreensaverRow>`
              INSERT INTO ${table} (id, version, enabled, idle_seconds, slide_seconds)
              VALUES (${id}, 1, ${flag}, ${idleSeconds}, ${slideSeconds})
              ON CONFLICT (id) DO NOTHING
              RETURNING ${columns}
            `
          : yield* sql<ScreensaverRow>`
              UPDATE ${table}
              SET version = version + 1, enabled = ${flag},
                idle_seconds = ${idleSeconds}, slide_seconds = ${slideSeconds}
              WHERE id = ${id} AND version = ${version} AND version < 2147483647
                AND (enabled <> ${flag} OR idle_seconds <> ${idleSeconds} OR slide_seconds <> ${slideSeconds})
              RETURNING ${columns}
            `;

      if (row !== undefined) {
        yield* notify;

        return screensaver(row);
      }

      const current = yield* get(id);

      if (
        current.version > 0 &&
        (version === current.version || version === current.version - 1) &&
        current.enabled === enabled &&
        current.idleSeconds === idleSeconds &&
        current.slideSeconds === slideSeconds
      )
        return current;

      return yield* new Conflict({ id });
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  return { get, update };
});

export class DisplayScreensaverStore extends Context.Service<
  DisplayScreensaverStore,
  Effect.Success<typeof make>
>()("@fridgedoor/server/DisplayScreensaverStore") {
  static readonly layer = Layer.effect(this, make);
}
