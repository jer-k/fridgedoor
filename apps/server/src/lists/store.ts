import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import {
  AddListItemsResult,
  type AddListItems,
  type GroupedListItem,
  type ListAisle,
  type ListItem,
  type ListItemAssignment,
  type ListTemplate,
  type NewListItem,
  type SharedList,
  type SharedListDetail,
} from "@fridgedoor/domain/lists";
import { Array, Context, Effect, Layer, Order, Schema } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { listAislesTable, listItemAssignmentsTable } from "../migrations/list-aisles.ts";
import {
  listBatchesTable,
  listItemsTable,
  listsTable,
  listTemplateItemsTable,
  listTemplatesTable,
} from "../migrations/lists.ts";
import { HouseholdChanges } from "../changes/household-changes.ts";

interface ListRow extends SharedList {
  readonly original_name: string;
  readonly template_fingerprint: string | null;
}

interface TemplateRevision {
  readonly version: string;
  readonly fingerprint: string;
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

type GroupedListRow = SharedList & { readonly aislesVersion: string } & (
    | { readonly kind: null }
    | {
        readonly kind: "aisle";
        readonly entryId: string;
        readonly label: string;
        readonly entryVersion: string;
      }
    | {
        readonly kind: "item";
        readonly entryId: string;
        readonly label: string;
        readonly entryVersion: string;
        readonly checked: number;
        readonly aisleId: string | null;
        readonly assignmentVersion: string | null;
      }
  );

interface AisleRow extends ListAisle {
  readonly original_name: string;
}

const readList = ({ id, name, version }: SharedList): SharedList => ({ id, name, version });

const readAisle = ({ id, name, version }: ListAisle): ListAisle => ({ id, name, version });

const readItem = ({ id, text, checked, version }: ItemRow): ListItem => ({
  id,
  text,
  checked: checked === 1,
  version,
});

const decodeBatchResult = Schema.decodeEffect(Schema.fromJsonString(AddListItemsResult));

/** Durable Object SQLite allows 100 bound values per statement. Each row uses six. */
const reviewedInsertChunkSize = 16;

const makeListStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const digest = yield* Digest.Digest;
  const { notify } = yield* HouseholdChanges;
  const lists = sql(listsTable);
  const items = sql(listItemsTable);
  const aisles = sql(listAislesTable);
  const assignments = sql(listItemAssignmentsTable);
  const batches = sql(listBatchesTable);
  const templates = sql(listTemplatesTable);
  const templateItems = sql(listTemplateItemsTable);

  const write = <A, E>(operation: Effect.Effect<A, E>) =>
    sql.withTransaction(operation).pipe(Effect.catchTag("SqlError", Effect.die));

  const fingerprintOf = (canonical: string) =>
    digest.digestHex(Digest.sha256, new TextEncoder().encode(canonical));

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

  const insertList = Effect.fn(function* (id: string, name: string, fingerprint: string | null) {
    const version = SecureRandom.uuidV4Unsafe();

    const [row] = yield* sql<SharedList>`
      INSERT INTO ${lists} (id, name, original_name, version, template_fingerprint)
      VALUES (${id}, ${name}, ${name}, ${version}, ${fingerprint})
      ON CONFLICT (id) DO NOTHING RETURNING id, name, version
    `;

    return row;
  });

  const replayList = Effect.fn(function* (id: string, name: string, fingerprint: string | null) {
    const [existing] = yield* sql<ListRow>`
      SELECT id, name, original_name, version, template_fingerprint
      FROM ${lists} WHERE id = ${id} AND deleted = 0
    `;

    if (existing?.original_name !== name || existing.template_fingerprint !== fingerprint) {
      return yield* new Conflict({ id });
    }

    return readList(existing);
  });

  const create = Effect.fn(function* (id: string, name: string) {
    const row = yield* insertList(id, name, null);

    if (row !== undefined) {
      yield* notify;

      return row;
    }

    return yield* replayList(id, name, null);
  }, write);

  const update = Effect.fn(function* (id: string, name: string, expected: string) {
    const current = yield* lockList(id);

    if (current.version !== expected) return yield* new Conflict({ id });

    if (current.name === name) return current;

    const version = SecureRandom.uuidV4Unsafe();
    yield* sql`UPDATE ${lists} SET name = ${name}, version = ${version} WHERE id = ${id}`;
    yield* notify;

    return { id, name, version };
  }, write);

  const remove = Effect.fn(function* (id: string, expected: string, aislesVersion?: string) {
    const current = yield* lockList(id);

    if (current.version !== expected) return yield* new Conflict({ id });

    const catalogConflict =
      aislesVersion === undefined
        ? sql`SELECT 1 FROM ${aisles} WHERE list_id = ${id} AND name IS NOT NULL`
        : sql`SELECT 1 FROM ${lists} WHERE id = ${id} AND aisles_version <> ${aislesVersion}`;

    const [blocked] = yield* sql`
      SELECT 1 FROM ${items} WHERE list_id = ${id} AND deleted = 0
      UNION ALL ${catalogConflict}
      LIMIT 1
    `;

    if (blocked !== undefined) return yield* new Conflict({ id });

    yield* sql`
      UPDATE ${lists} SET deleted = 1, name = '', original_name = '', template_fingerprint = NULL
      WHERE id = ${id}
    `;
    yield* sql`DELETE FROM ${items} WHERE list_id = ${id}`;
    yield* sql`DELETE FROM ${batches} WHERE list_id = ${id}`;
    yield* sql`DELETE FROM ${aisles} WHERE list_id = ${id}`;
    yield* notify;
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
    yield* notify;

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

    if (added.length > 0) yield* notify;

    return result;
  }, write);

  /** Build entries under the list write lock and insert every entry in order. */
  const addReviewedItems = <E>(
    listId: string,
    review: (list: typeof SharedListDetail.Type) => Effect.Effect<readonly NewListItem[], E>,
  ) =>
    write(
      Effect.gen(function* () {
        yield* lockList(listId);
        const entries = yield* get(listId).pipe(Effect.flatMap(review));
        const firstPosition = yield* nextPosition(listId);

        const rows = entries.map(({ id, text }, index) => ({
          list_id: listId,
          id,
          text,
          original_text: text,
          position: firstPosition + index,
          version: SecureRandom.uuidV4Unsafe(),
        }));

        for (const chunk of Array.chunksOf(rows, reviewedInsertChunkSize)) {
          const inserted = yield* sql<{ id: string }>`
            INSERT INTO ${items} ${sql.insert(chunk)}
            ON CONFLICT (list_id, id) DO NOTHING RETURNING id
          `;

          const insertedIds = new Set(inserted.map(({ id }) => id));
          const conflict = chunk.find(({ id }) => !insertedIds.delete(id));

          if (conflict) return yield* new Conflict({ id: conflict.id });
        }

        if (rows.length > 0) yield* notify;
      }),
    );

  const addItems = Effect.fn(function* (listId: string, request: AddListItems) {
    const canonical = JSON.stringify([
      request.skipActiveDuplicates ?? false,
      request.items.map(({ id, text }) => [id, text]),
    ]);

    const fingerprint = yield* fingerprintOf(canonical);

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
    yield* notify;

    return { id, text, checked, version };
  }, write);

  const removeItem = Effect.fn(function* (listId: string, id: string, expected: string) {
    yield* currentItem(listId, id, expected);
    yield* sql`
      UPDATE ${items} SET deleted = 1, text = '', original_text = ''
      WHERE list_id = ${listId} AND id = ${id}
    `;
    yield* sql`DELETE FROM ${assignments} WHERE list_id = ${listId} AND item_id = ${id}`;
    yield* notify;
  }, write);

  const getGrouped = Effect.fn(
    function* (id: string) {
      const rows = yield* sql<GroupedListRow>`
        WITH entries AS (
          SELECT list_id, 'aisle' AS kind, id, name AS label, version, position,
            0 AS checked, NULL AS aisle_id, NULL AS assignment_version
          FROM ${aisles} WHERE list_id = ${id} AND name IS NOT NULL
          UNION ALL
          SELECT i.list_id, 'item', i.id, i.text, i.version, i.position,
            i.checked, a.aisle_id, a.version
          FROM ${items} i LEFT JOIN ${assignments} a ON a.list_id = i.list_id AND a.item_id = i.id
          WHERE i.list_id = ${id} AND i.deleted = 0
        )
        SELECT l.id, l.name, l.version, l.aisles_version AS "aislesVersion",
          e.kind, e.id AS "entryId", e.label, e.version AS "entryVersion", e.checked,
          e.aisle_id AS "aisleId", e.assignment_version AS "assignmentVersion"
        FROM ${lists} l LEFT JOIN entries e ON e.list_id = l.id
        WHERE l.id = ${id} AND l.deleted = 0
        ORDER BY e.kind, e.checked, e.position
      `;

      const [first] = rows;

      if (first === undefined) return yield* new NotFound({ id });

      const grouped = new Map<string, ListAisle & { items: GroupedListItem[] }>();
      const unassigned: GroupedListItem[] = [];

      for (const row of rows) {
        if (row.kind === "aisle") {
          grouped.set(row.entryId, {
            id: row.entryId,
            name: row.label,
            version: row.entryVersion,
            items: [],
          });
        } else if (row.kind === "item") {
          const item = {
            id: row.entryId,
            text: row.label,
            version: row.entryVersion,
            checked: row.checked === 1,
            aisleId: row.aisleId,
            assignmentVersion: row.assignmentVersion ?? "initial",
          };

          if (item.aisleId === null) {
            unassigned.push(item);
          } else {
            grouped.get(item.aisleId)?.items.push(item);
          }
        }
      }

      return {
        ...readList(first),
        aislesVersion: first.aislesVersion,
        aisles: [...grouped.values()],
        unassigned,
      };
    },
    Effect.catchTag("SqlError", Effect.die),
  );

  const changedAisles = Effect.fn(function* (listId: string) {
    const version = SecureRandom.uuidV4Unsafe();
    yield* sql`UPDATE ${lists} SET aisles_version = ${version} WHERE id = ${listId}`;
    yield* notify;

    return version;
  });

  const findAisle = Effect.fn(function* (listId: string, id: string) {
    const [row] = yield* sql<AisleRow>`
      SELECT id, name, version, original_name FROM ${aisles}
      WHERE list_id = ${listId} AND id = ${id} AND name IS NOT NULL
    `;

    return row;
  });

  const createAisle = Effect.fn(function* (listId: string, id: string, name: string) {
    yield* lockList(listId);
    const version = SecureRandom.uuidV4Unsafe();

    const [created] = yield* sql<ListAisle>`
      INSERT INTO ${aisles} (list_id, id, name, original_name, version, position)
      SELECT ${listId}, ${id}, ${name}, ${name}, ${version}, COALESCE(MAX(position) + 1, 0)
      FROM ${aisles} WHERE list_id = ${listId}
      ON CONFLICT (list_id, id) DO NOTHING RETURNING id, name, version
    `;

    if (created !== undefined) {
      yield* changedAisles(listId);

      return created;
    }

    const existing = yield* findAisle(listId, id);

    if (existing?.original_name !== name) return yield* new Conflict({ id });

    return readAisle(existing);
  }, write);

  const currentAisle = Effect.fn(function* (listId: string, id: string, expected: string) {
    yield* lockList(listId);
    const aisle = yield* findAisle(listId, id);

    if (aisle === undefined) return yield* new NotFound({ id });

    if (aisle.version !== expected) return yield* new Conflict({ id });

    return readAisle(aisle);
  });

  const updateAisle = Effect.fn(function* (
    listId: string,
    id: string,
    name: string,
    expected: string,
  ) {
    const current = yield* currentAisle(listId, id, expected);

    if (current.name === name) return current;

    const version = SecureRandom.uuidV4Unsafe();
    yield* sql`
      UPDATE ${aisles} SET name = ${name}, version = ${version} WHERE list_id = ${listId} AND id = ${id}
    `;
    yield* changedAisles(listId);

    return { id, name, version };
  }, write);

  const removeAisle = Effect.fn(function* (listId: string, id: string, expected: string) {
    yield* currentAisle(listId, id, expected);
    const version = SecureRandom.uuidV4Unsafe();
    yield* sql`
      UPDATE ${assignments} SET aisle_id = NULL, version = ${version}
      WHERE list_id = ${listId} AND aisle_id = ${id}
    `;
    yield* sql`
      UPDATE ${aisles} SET name = NULL, original_name = NULL, position = NULL
      WHERE list_id = ${listId} AND id = ${id}
    `;
    yield* changedAisles(listId);
  }, write);

  const reorderAisles = Effect.fn(function* (
    listId: string,
    aisleIds: readonly string[],
    expected: string,
  ) {
    yield* lockList(listId);

    const [catalog] = yield* sql<{ aisles_version: string }>`
      SELECT aisles_version FROM ${lists} WHERE id = ${listId}
    `;

    if (catalog?.aisles_version !== expected) return yield* new Conflict({ id: listId });

    const current = yield* sql<{ id: string; position: number }>`
      SELECT id, position FROM ${aisles} WHERE list_id = ${listId} AND name IS NOT NULL ORDER BY position
    `;

    const positions = new Map(current.map(({ id, position }) => [id, position]));

    if (
      aisleIds.length !== positions.size ||
      new Set(aisleIds).size !== aisleIds.length ||
      !aisleIds.every((id) => positions.has(id))
    ) {
      return yield* new Conflict({ id: listId });
    }

    if (aisleIds.every((id, index) => current[index]?.id === id))
      return { aisleIds, version: expected };

    for (const [position, id] of aisleIds.entries()) {
      if (positions.get(id) !== position) {
        yield* sql`UPDATE ${aisles} SET position = ${position} WHERE list_id = ${listId} AND id = ${id}`;
      }
    }

    return { aisleIds, version: yield* changedAisles(listId) };
  }, write);

  const assignItemAisle = Effect.fn(function* (
    listId: string,
    id: string,
    { aisleId, assignmentVersion }: ListItemAssignment,
  ) {
    yield* lockList(listId);
    const item = yield* findItem(listId, id);

    if (item === undefined || item.deleted === 1) return yield* new NotFound({ id });

    const [current] = yield* sql<ListItemAssignment>`
      SELECT aisle_id AS "aisleId", version AS "assignmentVersion" FROM ${assignments}
      WHERE list_id = ${listId} AND item_id = ${id}
    `;

    if ((current?.assignmentVersion ?? "initial") !== assignmentVersion) {
      return yield* new Conflict({ id });
    }

    if ((current?.aisleId ?? null) === aisleId) return { aisleId, assignmentVersion };

    if (aisleId !== null && (yield* findAisle(listId, aisleId)) === undefined) {
      return yield* new NotFound({ id: aisleId });
    }

    const version = SecureRandom.uuidV4Unsafe();
    yield* sql`
      INSERT INTO ${assignments} (list_id, item_id, aisle_id, version)
      VALUES (${listId}, ${id}, ${aisleId}, ${version})
      ON CONFLICT (list_id, item_id) DO UPDATE SET aisle_id = excluded.aisle_id, version = excluded.version
    `;
    yield* notify;

    return { aisleId, assignmentVersion: version };
  }, write);

  const listTemplates = () =>
    sql<ListTemplate>`SELECT id, name, version FROM ${templates} WHERE name IS NOT NULL`.pipe(
      Effect.map(Array.sortWith((template: ListTemplate) => template.id, Order.String)),
      Effect.catchTag("SqlError", Effect.die),
    );

  const getTemplate = Effect.fn(
    function* (id: string) {
      const rows = yield* sql<ListTemplate & { text: string | null }>`
        SELECT t.id, t.name, t.version, i.text
        FROM ${templates} t LEFT JOIN ${templateItems} i ON i.template_id = t.id
        WHERE t.id = ${id} AND t.name IS NOT NULL
        ORDER BY i.position
      `;

      const [first] = rows;

      if (first === undefined) return yield* new NotFound({ id });

      return {
        ...readList(first),
        items: rows.flatMap(({ text }) => (text === null ? [] : [text])),
      };
    },
    Effect.catchTag("SqlError", Effect.die),
  );

  /** Serialize deletion with copying or replaying a template. */
  const lockTemplate = Effect.fn(function* (id: string) {
    const [row] = yield* sql<TemplateRevision>`
      UPDATE ${templates} SET version = version WHERE id = ${id} AND name IS NOT NULL
      RETURNING version, fingerprint
    `;

    return row;
  });

  const saveTemplate = Effect.fn(function* (
    id: string,
    sourceListId: string,
    name: string,
    fingerprint: string,
  ) {
    const version = SecureRandom.uuidV4Unsafe();

    const [created] = yield* sql<{ id: string }>`
      INSERT INTO ${templates} (id, name, version, fingerprint)
      VALUES (${id}, ${name}, ${version}, ${fingerprint})
      ON CONFLICT (id) DO NOTHING RETURNING id
    `;

    if (created === undefined) {
      const existing = yield* lockTemplate(id);

      if (existing?.fingerprint !== fingerprint) return yield* new Conflict({ id });

      return yield* getTemplate(id);
    }

    yield* lockList(sourceListId);
    yield* sql`
      INSERT INTO ${templateItems} (template_id, position, text)
      SELECT ${id}, position, text FROM ${items} WHERE list_id = ${sourceListId} AND deleted = 0
    `;
    yield* notify;

    return yield* getTemplate(id);
  }, write);

  const createTemplate = Effect.fn(function* (id: string, sourceListId: string, name: string) {
    const fingerprint = yield* fingerprintOf(JSON.stringify([sourceListId, name]));

    return yield* saveTemplate(id, sourceListId, name, fingerprint);
  });

  const copyTemplate = Effect.fn(function* (
    templateId: string,
    id: string,
    name: string,
    fingerprint: string,
  ) {
    const created = yield* insertList(id, name, fingerprint);

    if (created === undefined) return yield* replayList(id, name, fingerprint);

    const template = yield* lockTemplate(templateId);

    if (template === undefined) return yield* new NotFound({ id: templateId });

    const itemIdSeed = SecureRandom.uuidV4Unsafe();
    const itemVersionSeed = SecureRandom.uuidV4Unsafe();
    yield* sql`
      INSERT INTO ${items} (list_id, id, text, original_text, position, version)
      SELECT ${id}, ${itemIdSeed} || '-' || CAST(position AS TEXT), text, text, position,
        ${itemVersionSeed} || '-' || CAST(position AS TEXT)
      FROM ${templateItems} WHERE template_id = ${templateId}
    `;
    yield* notify;

    return created;
  }, write);

  const instantiateTemplate = Effect.fn(function* (templateId: string, id: string, name: string) {
    const fingerprint = yield* fingerprintOf(JSON.stringify([templateId, name]));

    return yield* copyTemplate(templateId, id, name, fingerprint);
  });

  const removeTemplate = Effect.fn(function* (id: string, expected: string) {
    const template = yield* lockTemplate(id);

    if (template === undefined) return yield* new NotFound({ id });

    if (template.version !== expected) return yield* new Conflict({ id });

    yield* sql`UPDATE ${templates} SET name = NULL, fingerprint = NULL WHERE id = ${id}`;
    yield* sql`DELETE FROM ${templateItems} WHERE template_id = ${id}`;
    yield* notify;
  }, write);

  return {
    list,
    get,
    create,
    update,
    remove,
    addItem,
    addItems,
    addReviewedItems,
    updateItem,
    removeItem,
    getGrouped,
    createAisle,
    updateAisle,
    removeAisle,
    reorderAisles,
    assignItemAisle,
    listTemplates,
    getTemplate,
    createTemplate,
    instantiateTemplate,
    removeTemplate,
  };
});

export class ListStore extends Context.Service<ListStore, Effect.Success<typeof makeListStore>>()(
  "@fridgedoor/server/ListStore",
) {
  static readonly layer = Layer.effect(ListStore, makeListStore).pipe(
    Layer.provide(Digest.layerWebCrypto),
  );
}
