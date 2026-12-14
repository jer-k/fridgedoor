import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Health } from "@fridgedoor/domain/health";
import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { SqlClient } from "effect/sql";

export const SystemHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "system",
  Effect.fn(function* (handlers) {
    const sql = yield* SqlClient.SqlClient;

    const database = sql.onDialectOrElse({
      pg: () => "pg" as const,
      orElse: () => "sqlite" as const,
    });

    return handlers.handle(
      "health",
      Effect.fn("system.health")(function* () {
        yield* sql`SELECT 1`.pipe(Effect.mapError(() => new DatabaseUnavailable()));

        return new Health({ status: "ok", database });
      }),
    );
  }),
);
