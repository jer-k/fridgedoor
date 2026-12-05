import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { clientLayer } from "../src/node/database.ts";

export const isolatedPostgresUrl = Effect.fnUntraced(function* (pg: string) {
  const schema = `fridgedoor_test_${SecureRandom.uuidV4Unsafe().replaceAll("-", "")}`;
  const client = clientLayer(pg);
  yield* Effect.acquireRelease(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      yield* sql`CREATE SCHEMA ${sql(schema)}`;
    }).pipe(Effect.provide(client)),
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;

        yield* sql`DROP SCHEMA ${sql(schema)} CASCADE`;
      }).pipe(Effect.provide(client), Effect.orDie),
  );

  const url = new URL(pg);
  url.searchParams.set("options", `-csearch_path=${schema}`);

  return url.toString();
});
