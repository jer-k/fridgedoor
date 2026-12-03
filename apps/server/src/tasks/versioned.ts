import { Conflict, NotFound } from "@fridgedoor/domain/calendar";
import { Effect } from "effect";
import { SecureRandom } from "effect/crypto";
import type { SqlClient } from "effect/sql";

export interface VersionedRow {
  readonly id: string;
  readonly data: string;
  readonly version: string;
}

export function versionedTable(sql: SqlClient.SqlClient, name: string) {
  const table = sql(name);

  const get = Effect.fn(function* (id: string) {
    const [row] = yield* sql<VersionedRow>`SELECT id, data, version FROM ${table} WHERE id = ${id}`;

    if (row === undefined) return yield* new NotFound({ id });

    return row;
  });

  const create = Effect.fn(function* (id: string, data: string) {
    const version = SecureRandom.uuidV4Unsafe();

    const [row] = yield* sql<VersionedRow>`
      INSERT INTO ${table} (id, data, version) VALUES (${id}, ${data}, ${version})
      ON CONFLICT (id) DO NOTHING RETURNING id, data, version
    `;

    if (row === undefined) return yield* new Conflict({ id });

    return row;
  });

  const update = Effect.fn(function* (id: string, data: string, expected: string) {
    const version = SecureRandom.uuidV4Unsafe();

    const [row] = yield* sql<VersionedRow>`
      UPDATE ${table} SET data = ${data}, version = ${version}
      WHERE id = ${id} AND version = ${expected} RETURNING id, data, version
    `;

    if (row !== undefined) return row;

    yield* get(id);

    return yield* new Conflict({ id });
  });

  const remove = Effect.fn(function* (id: string, expected: string) {
    const [row] = yield* sql`
      DELETE FROM ${table} WHERE id = ${id} AND version = ${expected} RETURNING id
    `;

    if (row !== undefined) return;

    yield* get(id);

    return yield* new Conflict({ id });
  });

  return { create, update, remove };
}
