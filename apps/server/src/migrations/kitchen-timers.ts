import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const kitchenTimersTable = "fridgedoor_kitchen_timers";

export const migrateKitchenTimers = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`CREATE TABLE ${sql(kitchenTimersTable)} (
    id TEXT NOT NULL PRIMARY KEY,
    name TEXT,
    duration_ms INTEGER,
    state TEXT NOT NULL,
    deadline_ms BIGINT,
    remaining_ms BIGINT,
    version TEXT NOT NULL,
    previous_version TEXT,
    CHECK (
      (state IN ('running', 'paused') AND name IS NOT NULL AND duration_ms IS NOT NULL
        AND duration_ms > 0)
      OR (state IN ('cancelled', 'dismissed') AND name IS NULL AND duration_ms IS NULL
        AND previous_version IS NOT NULL)
    ),
    CHECK (
      (state = 'running' AND deadline_ms IS NOT NULL AND deadline_ms >= 0 AND remaining_ms IS NULL)
      OR (state = 'paused' AND deadline_ms IS NULL AND remaining_ms IS NOT NULL AND remaining_ms > 0)
      OR (state IN ('cancelled', 'dismissed') AND deadline_ms IS NULL AND remaining_ms IS NULL)
    )
  )`;

  yield* sql`CREATE INDEX ${sql("fridgedoor_kitchen_timers_visible_idx")}
    ON ${sql(kitchenTimersTable)} (id) WHERE state IN ('running', 'paused')`;
});
