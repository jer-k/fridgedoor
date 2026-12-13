import { selectIds } from "@fridgedoor/calendar/sql";
import { Effect } from "effect";
import type { SqlClient } from "effect/sql";
import { taskSlotRevisionsTable } from "../migrations/index.ts";
import type { CompletionRow } from "./occurrences.ts";

export type SlotKey = Pick<CompletionRow, "occurrence_key" | "part_of_day" | "slot">;

interface RevisionRow extends SlotKey {
  readonly version: string;
  readonly operation_id: string | null;
  readonly operation_request: string | null;
}

export interface CompletionOperation {
  readonly id: string;
  readonly signature: string;
}

export function slotVersion(taskId: string, key: SlotKey, revision?: string) {
  return revision ?? JSON.stringify([taskId, key.occurrence_key, key.part_of_day, key.slot]);
}

export function slotRevisions(sql: SqlClient.SqlClient) {
  const revisions = sql(taskSlotRevisionsTable);

  return {
    versions: (taskId: string, occurrenceKeys: ReadonlyArray<string>) =>
      sql<Omit<RevisionRow, "operation_id" | "operation_request">>`
        SELECT occurrence_key, part_of_day, slot, version FROM ${revisions}
        WHERE task_id = ${taskId} AND occurrence_key IN (${selectIds(sql, occurrenceKeys)})`.pipe(
        Effect.map((rows) => new Map(rows.map((row) => [slotVersion(taskId, row), row.version]))),
      ),
    get: (taskId: string, key: SlotKey) =>
      sql<Pick<RevisionRow, "version" | "operation_id" | "operation_request">>`
        SELECT version, operation_id, operation_request
        FROM ${revisions} WHERE task_id = ${taskId} AND occurrence_key = ${key.occurrence_key}
        AND part_of_day = ${key.part_of_day} AND slot = ${key.slot}`.pipe(
        Effect.map(([row]) => row),
      ),
    set: (taskId: string, key: SlotKey, version: string, operation?: CompletionOperation) =>
      sql`INSERT INTO ${revisions}
        (task_id, occurrence_key, part_of_day, slot, version, operation_id, operation_request)
        VALUES (${taskId}, ${key.occurrence_key}, ${key.part_of_day}, ${key.slot}, ${version},
          ${operation?.id ?? null}, ${operation?.signature ?? null})
        ON CONFLICT (task_id, occurrence_key, part_of_day, slot) DO UPDATE SET
          version = excluded.version, operation_id = excluded.operation_id,
          operation_request = excluded.operation_request`.pipe(Effect.asVoid),
  };
}
