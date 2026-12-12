import { CalendarStore } from "@fridgedoor/calendar/sql";
import { Conflict, NotFound } from "@fridgedoor/domain/calendar";
import type { Countdown, CountdownWrite, NewCountdown } from "@fridgedoor/domain/countdowns";
import { DatabaseUnavailable } from "@fridgedoor/domain/health";
import { Array, Context, Effect, Layer, Order } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { countdownsTable } from "./migrations/index.ts";

interface CountdownRow extends Countdown {
  readonly original_name: string;
  readonly original_date: string;
  readonly previous_version: string | null;
}

const readCountdown = ({ id, name, date, version }: CountdownRow): Countdown => ({
  id,
  name,
  date,
  version,
});

const byDate = Order.mapInput(Order.String, (countdown: Countdown) => countdown.date);

const byId = Order.mapInput(Order.String, (countdown: Countdown) => countdown.id);

const makeCountdownStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notifyChange } = yield* CalendarStore;
  const table = sql(countdownsTable);

  const write = <A, E>(operation: Effect.Effect<A, E>) =>
    sql
      .withTransaction(operation)
      .pipe(Effect.catchTag("SqlError", () => new DatabaseUnavailable()));

  const list = () =>
    sql<Countdown>`SELECT id, name, date, version FROM ${table} WHERE name IS NOT NULL`.pipe(
      Effect.map(Array.sort(Order.combine(byDate, byId))),
      Effect.catchTag("SqlError", () => new DatabaseUnavailable()),
    );

  const findActive = (id: string) =>
    sql<CountdownRow>`
      SELECT id, name, date, version, original_name, original_date, previous_version
      FROM ${table} WHERE id = ${id} AND name IS NOT NULL
    `;

  const get = Effect.fnUntraced(
    function* (id: string) {
      const [row] = yield* findActive(id);

      if (row === undefined) return yield* new NotFound({ id });

      return readCountdown(row);
    },
    Effect.catchTag("SqlError", () => new DatabaseUnavailable()),
  );

  const create = Effect.fnUntraced(function* ({ id, name, date }: NewCountdown) {
    const version = SecureRandom.uuidV4Unsafe();

    const [created] = yield* sql<Countdown>`
      INSERT INTO ${table} (id, name, date, original_name, original_date, version)
      VALUES (${id}, ${name}, ${date}, ${name}, ${date}, ${version})
      ON CONFLICT (id) DO NOTHING RETURNING id, name, date, version
    `;

    if (created !== undefined) {
      yield* notifyChange;

      return created;
    }

    const [current] = yield* findActive(id);

    if (current?.original_name !== name || current.original_date !== date) {
      return yield* new Conflict({ id });
    }

    return readCountdown(current);
  }, write);

  const update = Effect.fnUntraced(function* (
    id: string,
    { name, date, version: expected }: CountdownWrite,
  ) {
    const version = SecureRandom.uuidV4Unsafe();

    const [updated] = yield* sql<Countdown>`
      UPDATE ${table} SET name = ${name}, date = ${date}, previous_version = version, version = ${version}
      WHERE id = ${id} AND version = ${expected} AND name IS NOT NULL
        AND (name <> ${name} OR date <> ${date})
      RETURNING id, name, date, version
    `;

    if (updated !== undefined) {
      yield* notifyChange;

      return updated;
    }

    const [current] = yield* findActive(id);

    if (current === undefined) return yield* new NotFound({ id });

    if (
      (current.version !== expected && current.previous_version !== expected) ||
      current.name !== name ||
      current.date !== date
    )
      return yield* new Conflict({ id });

    return readCountdown(current);
  }, write);

  const remove = Effect.fnUntraced(function* (id: string, version: string) {
    const [removed] = yield* sql<{ id: string }>`
      UPDATE ${table} SET name = NULL, date = NULL, original_name = NULL, original_date = NULL, previous_version = NULL
      WHERE id = ${id} AND version = ${version} AND name IS NOT NULL
      RETURNING id
    `;

    if (removed !== undefined) return yield* notifyChange;

    const [current] = yield* sql<{ name: string | null; version: string }>`
      SELECT name, version FROM ${table} WHERE id = ${id}
    `;

    if (current === undefined) return yield* new NotFound({ id });

    if (current.name === null && current.version === version) return;

    return yield* new Conflict({ id });
  }, write);

  return { list, get, create, update, remove };
});

export class CountdownStore extends Context.Service<
  CountdownStore,
  Effect.Success<typeof makeCountdownStore>
>()("@fridgedoor/server/CountdownStore") {
  static readonly layer = Layer.effect(this, makeCountdownStore);
}
