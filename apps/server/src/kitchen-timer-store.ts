import { CalendarStore } from "@fridgedoor/calendar/sql";
import { Conflict, NotFound } from "@fridgedoor/domain/calendar";
import { DatabaseUnavailable } from "@fridgedoor/domain/health";
import type { KitchenTimer, StartKitchenTimer } from "@fridgedoor/domain/kitchen-timers";
import { Array, Clock, Context, Effect, Layer, Order } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { kitchenTimersTable } from "./migrations/kitchen-timers.ts";

interface RevisionRow {
  readonly id: string;
  readonly version: string;
  readonly previous_version: string | null;
}

type VisibleRow = RevisionRow & {
  readonly name: string;
  readonly duration_ms: number;
} & (
    | { readonly state: "running"; readonly deadline_ms: number | string }
    | { readonly state: "paused"; readonly remaining_ms: number | string }
  );

type TimerRow = VisibleRow | (RevisionRow & { readonly state: "cancelled" | "dismissed" });

type Action = "pause" | "resume" | "cancel" | "dismiss";

const targetState = {
  pause: "paused",
  resume: "running",
  cancel: "cancelled",
  dismiss: "dismissed",
} as const satisfies Record<Action, TimerRow["state"]>;

const permittedActions: Record<KitchenTimer["state"], ReadonlyArray<Action>> = {
  running: ["pause", "cancel"],
  paused: ["resume", "cancel"],
  expired: ["dismiss"],
};

const isVisible = (row: TimerRow): row is VisibleRow =>
  row.state === "running" || row.state === "paused";

const readTimer = (row: VisibleRow, serverNowMs: number): KitchenTimer => {
  const details = { id: row.id, name: row.name, durationMs: row.duration_ms, version: row.version };

  if (row.state === "paused") {
    return { ...details, state: "paused", deadlineMs: null, remainingMs: Number(row.remaining_ms) };
  }

  const deadlineMs = Number(row.deadline_ms);
  const remainingMs = deadlineMs - serverNowMs;

  return remainingMs > 0
    ? { ...details, state: "running", deadlineMs, remainingMs }
    : { ...details, state: "expired", deadlineMs, remainingMs: 0 };
};

const makeKitchenTimerStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notifyChange } = yield* CalendarStore;
  const { currentTimeMillis } = yield* Clock.Clock;
  const table = sql(kitchenTimersTable);
  const lock = sql.onDialectOrElse({ pg: () => sql`FOR UPDATE`, orElse: () => sql`` });

  const unavailable = () => new DatabaseUnavailable();

  const write = <A, E>(operation: Effect.Effect<A, E>) =>
    sql.withTransaction(operation).pipe(Effect.catchTag("SqlError", unavailable));

  const snapshot = (row: VisibleRow) =>
    Effect.map(currentTimeMillis, (serverNowMs) => ({
      serverNowMs,
      timer: readTimer(row, serverNowMs),
    }));

  const find = (id: string, forWrite = false) =>
    sql<TimerRow>`SELECT * FROM ${table} WHERE id = ${id} ${forWrite ? lock : sql``}`;

  const list = Effect.fnUntraced(
    function* () {
      const rows = yield* sql<VisibleRow>`
        SELECT * FROM ${table} WHERE state IN ('running', 'paused')
      `;

      const serverNowMs = yield* currentTimeMillis;

      return {
        serverNowMs,
        timers: Array.sortWith(rows, (row) => row.id, Order.String).map((row) =>
          readTimer(row, serverNowMs),
        ),
      };
    },
    Effect.catchTag("SqlError", unavailable),
  );

  const get = Effect.fnUntraced(
    function* (id: string) {
      const [row] = yield* find(id);

      if (row === undefined || !isVisible(row)) return yield* new NotFound({ id });

      return yield* snapshot(row);
    },
    Effect.catchTag("SqlError", unavailable),
  );

  const start = Effect.fnUntraced(
    function* ({ id, name, durationMs }: StartKitchenTimer) {
      const now = yield* currentTimeMillis;
      const version = SecureRandom.uuidV4Unsafe();

      const [created] = yield* sql<VisibleRow>`
        INSERT INTO ${table} (id, name, duration_ms, state, deadline_ms, version)
        VALUES (${id}, ${name}, ${durationMs}, 'running', ${now + durationMs}, ${version})
        ON CONFLICT (id) DO NOTHING RETURNING *
      `;

      if (created !== undefined) {
        yield* notifyChange;

        return created;
      }

      const [row] = yield* find(id);

      if (
        row === undefined ||
        !isVisible(row) ||
        row.name !== name ||
        row.duration_ms !== durationMs
      ) {
        return yield* new Conflict({ id });
      }

      return row;
    },
    write,
    Effect.flatMap(snapshot),
  );

  const transition = Effect.fnUntraced(function* (id: string, action: Action, expected: string) {
    const [row] = yield* find(id, true);

    if (row === undefined) return yield* new NotFound({ id });

    const state = targetState[action];

    if (row.previous_version === expected && row.state === state) return row;

    if (row.version !== expected || !isVisible(row)) return yield* new Conflict({ id });

    const now = yield* currentTimeMillis;
    const timer = readTimer(row, now);

    if (!permittedActions[timer.state].includes(action)) return yield* new Conflict({ id });

    const terminal = action === "cancel" || action === "dismiss";

    const [updated] = yield* sql<TimerRow>`
      UPDATE ${table} SET
        name = ${terminal ? null : timer.name},
        duration_ms = ${terminal ? null : timer.durationMs},
        state = ${state},
        deadline_ms = ${action === "resume" ? now + timer.remainingMs : null},
        remaining_ms = ${action === "pause" ? timer.remainingMs : null},
        previous_version = version,
        version = ${SecureRandom.uuidV4Unsafe()}
      WHERE id = ${id} AND version = ${expected}
      RETURNING *
    `;

    if (updated === undefined) return yield* new Conflict({ id });

    yield* notifyChange;

    return updated;
  }, write);

  const changeRunningState = (id: string, action: "pause" | "resume", version: string) =>
    transition(id, action, version).pipe(
      Effect.flatMap((row) => (isVisible(row) ? snapshot(row) : new Conflict({ id }))),
    );

  return {
    list,
    get,
    start,
    pause: (id: string, version: string) => changeRunningState(id, "pause", version),
    resume: (id: string, version: string) => changeRunningState(id, "resume", version),
    cancel: (id: string, version: string) => transition(id, "cancel", version).pipe(Effect.asVoid),
    dismiss: (id: string, version: string) =>
      transition(id, "dismiss", version).pipe(Effect.asVoid),
  };
});

export class KitchenTimerStore extends Context.Service<
  KitchenTimerStore,
  Effect.Success<typeof makeKitchenTimerStore>
>()("@fridgedoor/server/KitchenTimerStore") {
  static readonly layer = Layer.effect(this, makeKitchenTimerStore);
}
