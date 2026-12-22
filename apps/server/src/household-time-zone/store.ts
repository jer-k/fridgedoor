import {
  HouseholdTimeZoneMismatch,
  type HouseholdTimeZone,
} from "@fridgedoor/domain/household-time-zone";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { householdTimeZoneTable } from "../migrations/index.ts";
import { rewardTransaction } from "../rewards/write.ts";

const readSetting = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  mode?: "share" | "update",
) {
  const lock = sql.onDialectOrElse({
    pg: () => {
      switch (mode) {
        case "share":
          return sql`FOR SHARE`;
        case "update":
          return sql`FOR UPDATE`;
        default:
          return sql``;
      }
    },
    orElse: () => sql``,
  });

  const [row] = yield* sql<HouseholdTimeZone>`
    SELECT time_zone AS "timeZone", version FROM ${sql(householdTimeZoneTable)}
    WHERE singleton = 1 ${lock}
  `.pipe(Effect.mapError(() => new DatabaseUnavailable()));

  return row ?? (yield* new DatabaseUnavailable());
});

const zoneAtEpoch = (timeZone: string) =>
  Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(timeZone);

/** Check the zone inside the write transaction, holding the same row that settings updates lock. */
export const requireHouseholdTimeZone = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  boardTimeZone: string,
) {
  const { timeZone } = yield* readSetting(sql, "share");

  if (
    timeZone !== null &&
    timeZone !== boardTimeZone &&
    !zoneAtEpoch(timeZone).equals(zoneAtEpoch(boardTimeZone))
  )
    return yield* new HouseholdTimeZoneMismatch({ timeZone });
});

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
  const transact = rewardTransaction(sql);

  const get = readSetting(sql);

  const update = Effect.fnUntraced(
    function* ({ timeZone, version }: HouseholdTimeZone) {
      const current = yield* readSetting(sql, "update");

      if (
        current.timeZone === timeZone &&
        (current.version === version || current.version - 1 === version)
      )
        return current;

      if (current.version !== version || version === 2_147_483_647)
        return yield* new Conflict({ id: "household-time-zone" });

      const next = { timeZone, version: version + 1 };
      yield* sql`UPDATE ${sql(householdTimeZoneTable)}
        SET time_zone = ${next.timeZone}, version = ${next.version} WHERE singleton = 1`;
      yield* notify;

      return next;
    },
    transact,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  return { get, update };
});

export class HouseholdTimeZoneStore extends Context.Service<
  HouseholdTimeZoneStore,
  Effect.Success<typeof make>
>()("@fridgedoor/server/HouseholdTimeZoneStore") {
  static readonly layer = Layer.effect(this, make);
}
