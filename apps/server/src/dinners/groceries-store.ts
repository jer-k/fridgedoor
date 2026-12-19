import { WeekGroceriesReceipt } from "@fridgedoor/domain/dinners";
import { Conflict } from "@fridgedoor/domain/shared";
import { Context, Effect, Layer, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { weekGroceriesReceiptsTable } from "./groceries-migration.ts";

const decodeReceipt = Schema.decodeEffect(Schema.fromJsonString(WeekGroceriesReceipt));

const makeWeekGroceriesStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const receipts = sql(weekGroceriesReceiptsTable);

  /** Claim the request before reading mutable state, and save its result with the list writes. */
  const commit = <E>(
    requestId: string,
    fingerprint: string,
    operation: Effect.Effect<WeekGroceriesReceipt, E>,
  ) =>
    sql
      .withTransaction(
        Effect.gen(function* () {
          const [claimed] = yield* sql`
        INSERT INTO ${receipts} (request_id, fingerprint) VALUES (${requestId}, ${fingerprint})
        ON CONFLICT (request_id) DO NOTHING RETURNING request_id
      `;

          if (claimed === undefined) {
            const [previous] = yield* sql<{ fingerprint: string; result: string }>`
          SELECT fingerprint, result FROM ${receipts} WHERE request_id = ${requestId}
        `;

            if (previous?.fingerprint !== fingerprint)
              return yield* new Conflict({ id: requestId });

            return yield* decodeReceipt(previous.result).pipe(Effect.orDie);
          }

          const result = yield* operation;
          yield* sql`UPDATE ${receipts} SET result = ${JSON.stringify(result)} WHERE request_id = ${requestId}`;

          return result;
        }),
      )
      .pipe(Effect.catchTag("SqlError", Effect.die));

  return { commit };
});

export class WeekGroceriesStore extends Context.Service<
  WeekGroceriesStore,
  Effect.Success<typeof makeWeekGroceriesStore>
>()("@fridgedoor/server/WeekGroceriesStore") {
  static readonly layer = Layer.effect(this, makeWeekGroceriesStore);
}
