import type {
  Announcement,
  AnnouncementEdit,
  AnnouncementPin,
  NewAnnouncement,
} from "@fridgedoor/domain/announcements";
import { Conflict, DatabaseUnavailable, NotFound } from "@fridgedoor/domain/shared";
import { Array, Context, Effect, Layer, Order } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { announcementsTable } from "./migration.ts";

interface ActiveRow extends Omit<Announcement, "pinned"> {
  readonly pinned: 0 | 1;
}

interface RevisionRow extends ActiveRow {
  readonly original_text: string;
  readonly previous_version: string | null;
  readonly previous_field: "text" | "pinned" | null;
}

const read = ({ id, text, pinned, version }: ActiveRow): Announcement => ({
  id,
  text,
  pinned: pinned === 1,
  version,
});

const listOrder = Order.combine(
  Order.mapInput(Order.Number, (row: ActiveRow) => -row.pinned),
  Order.mapInput(Order.String, (row: ActiveRow) => row.id),
);

const makeAnnouncementStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
  const table = sql(announcementsTable);

  const write = <A, E>(operation: Effect.Effect<A, E>) =>
    sql
      .withTransaction(operation)
      .pipe(Effect.catchTag("SqlError", () => new DatabaseUnavailable()));

  const list = () =>
    sql<ActiveRow>`SELECT id, text, pinned, version FROM ${table} WHERE text IS NOT NULL`.pipe(
      Effect.map((rows) => Array.sort(rows, listOrder).map(read)),
      Effect.catchTag("SqlError", () => new DatabaseUnavailable()),
    );

  const findActive = (id: string) =>
    sql<RevisionRow>`
      SELECT id, text, pinned, version, original_text, previous_version, previous_field
      FROM ${table} WHERE id = ${id} AND text IS NOT NULL
    `;

  const create = Effect.fnUntraced(function* ({ id, text }: NewAnnouncement) {
    const [created] = yield* sql<ActiveRow>`
      INSERT INTO ${table} (id, text, pinned, version, original_text)
      VALUES (${id}, ${text}, 0, ${SecureRandom.uuidV4Unsafe()}, ${text})
      ON CONFLICT (id) DO NOTHING RETURNING id, text, pinned, version
    `;

    if (created !== undefined) {
      yield* notify;

      return read(created);
    }

    const [current] = yield* findActive(id);

    if (current?.original_text !== text) return yield* new Conflict({ id });

    return read(current);
  }, write);

  const change = Effect.fnUntraced(function* (
    id: string,
    expected: string,
    { field, value }: { field: "text"; value: string } | { field: "pinned"; value: 0 | 1 },
  ) {
    const column = sql(field);

    const [updated] = yield* sql<ActiveRow>`
      UPDATE ${table}
      SET ${column} = ${value}, version = ${SecureRandom.uuidV4Unsafe()},
        previous_version = version, previous_field = ${field}
      WHERE id = ${id} AND version = ${expected} AND text IS NOT NULL AND ${column} <> ${value}
      RETURNING id, text, pinned, version
    `;

    if (updated !== undefined) {
      yield* notify;

      return read(updated);
    }

    const [current] = yield* findActive(id);

    if (current === undefined) return yield* new NotFound({ id });

    const replay = current.previous_version === expected && current.previous_field === field;

    if (current[field] !== value || (current.version !== expected && !replay)) {
      return yield* new Conflict({ id });
    }

    return read(current);
  }, write);

  const update = (id: string, { text, version }: AnnouncementEdit) =>
    change(id, version, { field: "text", value: text });

  const setPinned = (id: string, { pinned, version }: AnnouncementPin) =>
    change(id, version, { field: "pinned", value: pinned ? 1 : 0 });

  const remove = Effect.fnUntraced(function* (id: string, version: string) {
    const [removed] = yield* sql<{ id: string }>`
      UPDATE ${table}
      SET text = NULL, pinned = 0, original_text = NULL, previous_version = NULL, previous_field = NULL
      WHERE id = ${id} AND version = ${version} AND text IS NOT NULL
      RETURNING id
    `;

    if (removed !== undefined) return yield* notify;

    const [current] = yield* sql<{ text: string | null; version: string }>`
      SELECT text, version FROM ${table} WHERE id = ${id}
    `;

    if (current === undefined) return yield* new NotFound({ id });

    if (current.text === null && current.version === version) return;

    return yield* new Conflict({ id });
  }, write);

  return { list, create, update, setPinned, remove };
});

/** Public store for shared announcements. All writes signal changes after commit. */
export class AnnouncementStore extends Context.Service<
  AnnouncementStore,
  Effect.Success<typeof makeAnnouncementStore>
>()("@fridgedoor/server/AnnouncementStore") {
  static readonly layer = Layer.effect(this, makeAnnouncementStore);
}
