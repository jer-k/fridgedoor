import { CalendarStore } from "@fridgedoor/calendar/sql";
import { Conflict, NotFound } from "@fridgedoor/domain/calendar";
import {
  AddListItemsResult,
  type AddListItems,
  type ListItem,
  type NewListItem,
  type SharedList,
} from "@fridgedoor/domain/lists";
import { Array, Context, Effect, Layer, Order, Schema } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { listBatchesTable, listItemsTable, listsTable } from "../migrations/lists.ts";

interface ListRow extends SharedList {
  readonly original_name: string;
}

interface ItemRow extends NewListItem {
  readonly checked: number;
  readonly version: string;
  readonly original_text: string;
  readonly deleted: number;
}

type ListDetailRow = SharedList &
  (
    | { readonly itemId: null }
    | {
        readonly itemId: string;
        readonly text: string;
        readonly checked: number;
        readonly itemVersion: string;
      }
  );

const readList = ({ id, name, version }: SharedList): SharedList => ({ id, name, version });

const readItem = ({ id, text, checked, version }: ItemRow): ListItem => ({
  id,
  text,
  checked: checked === 1,
  version,
});

const decodeBatchResult = Schema.decodeEffect(Schema.fromJsonString(AddListItemsResult));

const makeListStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const digest = yield* Digest.Digest;
  const { notifyChange } = yield* CalendarStore;
  const lists = sql(listsTable);
  const items = sql(listItemsTable);
  const batches = sql(listBatchesTable);

  const write = <A, E>(operation: Effect.Effect<A, E>) =>
    sql.withTransaction(operation).pipe(Effect.catchTag("SqlError", Effect.die));

  const list = () =>
    sql<SharedList>`SELECT id, name, version FROM ${lists} WHERE deleted = 0`.pipe(
      Effect.map(Array.sortWith((list: SharedList) => list.id, Order.String)),
      Effect.catchTag("SqlError", Effect.die),
    );

  const get = Effect.fn(
    function* (id: string) {
      const rows = yield* sql<ListDetailRow>`
        SELECT l.id, l.name, l.version, i.id AS "itemId", i.text, i.checked, i.version AS "itemVersion"
        FROM ${lists} l LEFT JOIN ${items} i ON i.list_id = l.id AND i.deleted = 0
        WHERE l.id = ${id} AND l.deleted = 0
        ORDER BY i.checked, i.position
      `;

      const [first] = rows;

      if (first === undefined) return yield* new NotFound({ id });

      const listItems: ListItem[] = [];

      for (const row of rows) {
        if (row.itemId !== null) {
          listItems.push({
            id: row.itemId,
            text: row.text,
            checked: row.checked === 1,
            version: row.itemVersion,
          });
        }
      }

      return { ...readList(first), items: listItems };
    },
    Effect.catchTag("SqlError", Effect.die),
  );

  /** Serialize writes to this list, including duplicate checks, on both SQL dialects. */
  const lockList = Effect.fn(function* (id: string) {
    const [row] = yield* sql<SharedList>`
      UPDATE ${lists} SET version = version WHERE id = ${id} AND deleted = 0
      RETURNING id, name, version
    `;

    if (row === undefined) return yield* new NotFound({ id });

    return row;
  });

  const create = Effect.fn(function* (id: string, name: string) {
    const version = SecureRandom.uuidV4Unsafe();

    const [row] = yield* sql<SharedList>`
      INSERT INTO ${lists} (id, name, original_name, version) VALUES (${id}, ${name}, ${name}, ${version})
      ON CONFLICT (id) DO NOTHING RETURNING id, name, version
    `;

    if (row !== undefined) {
      yield* notifyChange;

      return row;
    }

    const [existing] = yield* sql<ListRow>`
      SELECT id, name, original_name, version FROM ${lists} WHERE id = ${id} AND deleted = 0
    `;

    if (existing?.original_name !== name) return yield* new Conflict({ id });

    return readList(existing);
  }, write);

  const update = Effect.fn(function* (id: string, name: string, expected: string) {
    const current = yield* lockList(id);

    if (current.version !== expected) return yield* new Conflict({ id });

    if (current.name === name) return current;

    const version = SecureRandom.uuidV4Unsafe();
    yield* sql`UPDATE ${lists} SET name = ${name}, version = ${version} WHERE id = ${id}`;
    yield* notifyChange;

    return { id, name, version };
  }, write);

  const remove = Effect.fn(function* (id: string, expected: string) {
    const current = yield* lockList(id);

    if (current.version !== expected) return yield* new Conflict({ id });

    const [item] = yield* sql`
      SELECT 1 FROM ${items} WHERE list_id = ${id} AND deleted = 0 LIMIT 1
    `;

    if (item !== undefined) return yield* new Conflict({ id });

    yield* sql`UPDATE ${lists} SET deleted = 1, name = '', original_name = '' WHERE id = ${id}`;
    yield* sql`DELETE FROM ${items} WHERE list_id = ${id}`;
    yield* sql`DELETE FROM ${batches} WHERE list_id = ${id}`;
    yield* notifyChange;
  }, write);

  const findItem = Effect.fn(function* (listId: string, id: string) {
    const [row] = yield* sql<ItemRow>`
      SELECT id, text, checked, version, original_text, deleted FROM ${items}
      WHERE list_id = ${listId} AND id = ${id}
    `;

    return row;
  });

  const nextPosition = Effect.fn(function* (listId: string) {
    const [row] = yield* sql<{ position: number | null }>`
      SELECT MAX(position) + 1 AS position FROM ${items} WHERE list_id = ${listId}
    `;

    return row?.position ?? 0;
  });

  const insertItem = Effect.fn(function* (listId: string, item: NewListItem, position: number) {
    const { id, text } = item;
    const version = SecureRandom.uuidV4Unsafe();
    yield* sql`
      INSERT INTO ${items} (list_id, id, text, original_text, position, version)
      VALUES (${listId}, ${id}, ${text}, ${text}, ${position}, ${version})
    `;

    return { id, text, checked: false, version };
  });

  const addItem = Effect.fn(function* (listId: string, item: NewListItem) {
    yield* lockList(listId);
    const existing = yield* findItem(listId, item.id);

    if (existing !== undefined) {
      if (existing.deleted === 1 || existing.original_text !== item.text) {
        return yield* new Conflict({ id: item.id });
      }

      return readItem(existing);
    }

    const created = yield* insertItem(listId, item, yield* nextPosition(listId));
    yield* notifyChange;

    return created;
  }, write);

  const commitBatch = Effect.fn(function* (
    listId: string,
    request: AddListItems,
    fingerprint: string,
  ) {
    yield* lockList(listId);
    const { requestId, items: entries, skipActiveDuplicates = false } = request;

    const [previous] = yield* sql<{ fingerprint: string; result: string }>`
      SELECT fingerprint, result FROM ${batches} WHERE list_id = ${listId} AND request_id = ${requestId}
    `;

    if (previous !== undefined) {
      if (previous.fingerprint !== fingerprint) return yield* new Conflict({ id: requestId });

      return yield* decodeBatchResult(previous.result).pipe(Effect.orDie);
    }

    const active = skipActiveDuplicates
      ? yield* sql<{ text: string }>`
          SELECT text FROM ${items} WHERE list_id = ${listId} AND deleted = 0 AND checked = 0
        `
      : [];

    const activeText = new Set(active.map(({ text }) => text));
    const added: string[] = [];
    const skipped: string[] = [];
    let position = yield* nextPosition(listId);

    for (const entry of entries) {
      const { id, text } = entry;

      if ((yield* findItem(listId, id)) !== undefined) return yield* new Conflict({ id });

      if (skipActiveDuplicates && activeText.has(text)) {
        skipped.push(id);
      } else {
        yield* insertItem(listId, entry, position);
        activeText.add(text);
        added.push(id);
        position += 1;
      }
    }

    const result = { added, skipped };
    yield* sql`
      INSERT INTO ${batches} (list_id, request_id, fingerprint, result)
      VALUES (${listId}, ${requestId}, ${fingerprint}, ${JSON.stringify(result)})
    `;

    if (added.length > 0) yield* notifyChange;

    return result;
  }, write);

  const addItems = Effect.fn(function* (listId: string, request: AddListItems) {
    const canonical = JSON.stringify([
      request.skipActiveDuplicates ?? false,
      request.items.map(({ id, text }) => [id, text]),
    ]);

    const fingerprint = yield* digest.digestHex(Digest.sha256, new TextEncoder().encode(canonical));

    return yield* commitBatch(listId, request, fingerprint);
  });

  const currentItem = Effect.fn(function* (listId: string, id: string, expected: string) {
    yield* lockList(listId);
    const row = yield* findItem(listId, id);

    if (row === undefined || row.deleted === 1) return yield* new NotFound({ id });

    if (row.version !== expected) return yield* new Conflict({ id });

    return readItem(row);
  });

  const updateItem = Effect.fn(function* (
    listId: string,
    id: string,
    text: string,
    checked: boolean,
    expected: string,
  ) {
    const current = yield* currentItem(listId, id, expected);

    if (current.text === text && current.checked === checked) return current;

    const version = SecureRandom.uuidV4Unsafe();
    yield* sql`
      UPDATE ${items} SET text = ${text}, checked = ${checked ? 1 : 0}, version = ${version}
      WHERE list_id = ${listId} AND id = ${id}
    `;
    yield* notifyChange;

    return { id, text, checked, version };
  }, write);

  const removeItem = Effect.fn(function* (listId: string, id: string, expected: string) {
    yield* currentItem(listId, id, expected);
    yield* sql`
      UPDATE ${items} SET deleted = 1, text = '', original_text = ''
      WHERE list_id = ${listId} AND id = ${id}
    `;
    yield* notifyChange;
  }, write);

  return { list, get, create, update, remove, addItem, addItems, updateItem, removeItem };
});

export class ListStore extends Context.Service<ListStore, Effect.Success<typeof makeListStore>>()(
  "@fridgedoor/server/ListStore",
) {
  static readonly layer = Layer.effect(ListStore, makeListStore).pipe(
    Layer.provide(Digest.layerWebCrypto),
  );
}
