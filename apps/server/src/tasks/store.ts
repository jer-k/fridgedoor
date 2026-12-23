import { DateString } from "@fridgedoor/calendar/model";
import { selectIds } from "@fridgedoor/calendar/sql";
import { Conflict, DatabaseUnavailable, NotFound } from "@fridgedoor/domain/shared";
import type {
  TaskRecognition,
  TaskRecognitionQuery,
  TaskRecognitionWrite,
} from "@fridgedoor/domain/task-recognition";
import {
  InvalidTaskRequest,
  TaskDetails,
  TaskOccurrenceQuery,
  TaskViewDetails,
  UnknownTaskMember,
  type Task,
  type TaskCompletion,
  type TaskCompletionGuard,
  type TaskCompletionTarget,
  type TaskOrder,
  type TaskRoutineQuery,
  type TaskStreaksQuery,
  type VersionedTaskOccurrence,
} from "@fridgedoor/domain/tasks";
import { Clock, Context, Effect, Equal, Layer, Predicate, Result, Schema, Struct } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { SqlClient, SqlError, type Statement } from "effect/sql";
import { checkPendingChoreBonuses } from "../allowances/removal.ts";
import { recordAllowanceCompletion } from "../allowances/completion.ts";
import { requireHouseholdTimeZone } from "../household-time-zone/store.ts";
import {
  membersTable,
  taskAssigneesTable,
  taskCompletionsTable,
  taskOnceSlotRevisionsTable,
  taskRecognitionTable,
  tasksTable,
  taskViewsTable,
} from "../migrations/index.ts";
import { reviseRewardBalances, rewardTransaction } from "../rewards/write.ts";
import {
  compareOccurrences,
  completionSlot,
  cycleFinisher,
  occurrenceDayRange,
  occurrenceRange,
  planTaskOccurrences,
  projectRoutine,
  validCompletionKey,
  type CompletionRow,
  type OccurrenceRange,
} from "./occurrences.ts";
import {
  slotRevisions,
  slotVersion,
  type CompletionOperation,
  type SlotKey,
} from "./slot-revisions.ts";
import { liveRecognition } from "./recognition.ts";
import { readTaskStreaks } from "./streaks.ts";
import { versionedTable, type VersionedRow } from "./versioned.ts";
import { HouseholdChanges } from "../changes/household-changes.ts";

const taskData = Schema.fromJsonString(TaskDetails.mapFields(Struct.omit(["assignees"])));

const viewData = Schema.fromJsonString(TaskViewDetails);

const decodeTask = Schema.decodeEffect(taskData);

const encodeTask = Schema.encodeEffect(taskData);

const decodeView = Schema.decodeEffect(viewData);

const encodeView = Schema.encodeEffect(viewData);

interface TaskRow extends VersionedRow {
  readonly member_id: string | null;
  readonly incarnation: string;
  readonly reminder_created_at: string | null;
}

interface TaskRead {
  readonly row: TaskRow;
  readonly assignees: string[];
}

interface RecognitionRow extends Pick<CompletionRow, "occurrence_key" | "part_of_day" | "at"> {
  readonly task_id: string;
  readonly member_id: string;
  readonly completion_version: string;
  readonly recognition_version: string;
  readonly previous_recognition_version: string | null;
  readonly starred_at: string | null;
}

interface PreparationCompletionWrite {
  readonly version: string;
  readonly operationId: string;
  readonly request: string;
  readonly atMs: number;
}

interface CompletionOptions {
  readonly expectedPersonalSlot: string | undefined;
  readonly preparation?: PreparationCompletionWrite;
  readonly guard?: TaskCompletionGuard | undefined;
}

const readRecognition = (row: RecognitionRow): TaskRecognition => ({
  taskId: row.task_id,
  occurrenceKey: row.occurrence_key,
  partOfDay: row.part_of_day === "" ? null : row.part_of_day,
  memberId: row.member_id,
  completionVersion: row.completion_version,
  recognitionVersion: row.recognition_version,
  completedAt: row.at,
  starredAt: row.starred_at,
});

const readTask = Effect.fn(function* ({
  row,
  assignees,
}: TaskRead): Effect.fn.Return<Task, Schema.SchemaError> {
  const details = yield* decodeTask(row.data);

  return { ...details, id: row.id, version: row.version, assignees };
});

const readView = Effect.fn(function* (row: VersionedRow) {
  const details = yield* decodeView(row.data);

  return { ...details, id: row.id, version: row.version };
});

function groupTasks(rows: ReadonlyArray<TaskRow>) {
  const byId = new Map<string, TaskRead>();

  for (const row of rows) {
    let entry = byId.get(row.id);

    if (entry === undefined) {
      entry = { row, assignees: [] };
      byId.set(row.id, entry);
    }

    if (row.member_id !== null) entry.assignees.push(row.member_id);
  }

  return [...byId.values()];
}

const isAfterCompletion = Predicate.isTagged("AfterCompletion");

const isCycleDate = Schema.is(DateString);

const invalidCycle = () =>
  new InvalidTaskRequest({ message: "The occurrence key does not identify a valid task cycle" });

const isPreparationTask = (task: Task) =>
  Predicate.isTagged(task.schedule, "Once") &&
  task.completion === "each" &&
  task.assignees.length > 0;

const millisecondBound = (instant: Temporal.Instant) =>
  instant.round({ smallestUnit: "millisecond", roundingMode: "ceil" }).epochMilliseconds;

/**
 * Runs inside a reorder transaction when a linkable task gets a new revision but keeps its
 * schedule, parts of day and assignees. Areas that reference task revisions use it to keep those
 * references valid.
 */
export class TaskReorderHook extends Context.Service<
  TaskReorderHook,
  {
    readonly positionChanged: (
      taskId: string,
      previousVersion: string,
      nextVersion: string,
    ) => Effect.Effect<void, SqlError.SqlError>;
  }
>()("@fridgedoor/server/TaskReorderHook") {}

const makeTaskStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
  const reorderHook = yield* TaskReorderHook;
  const digest = yield* Digest.Digest;
  const tasks = sql(tasksTable);
  const views = sql(taskViewsTable);
  const assignees = sql(taskAssigneesTable);
  const completions = sql(taskCompletionsTable);
  const revisions = slotRevisions(sql);
  const onceSlotRevisions = sql(taskOnceSlotRevisionsTable);
  const recognition = sql(taskRecognitionTable);
  const reviewableCompletions = liveRecognition(sql);
  const members = sql(membersTable);
  const transact = rewardTransaction(sql);

  const memberKeyShare = sql.onDialectOrElse({
    pg: () => sql`FOR KEY SHARE OF m`,
    orElse: () => sql``,
  });

  const memberShare = sql.onDialectOrElse({ pg: () => sql`FOR SHARE OF m`, orElse: () => sql`` });

  const fingerprint = (fields: ReadonlyArray<unknown>) =>
    digest.digestHex(Digest.sha256, new TextEncoder().encode(JSON.stringify(fields)));

  /** Member deletion can remove an assignee without updating the task row. */
  const observedTaskVersion = (task: Task) => fingerprint([task.version, ...task.assignees]);

  const taskWrites = versionedTable(sql, tasksTable);
  const viewWrites = versionedTable(sql, taskViewsTable);

  const write = <A, E>(operation: Effect.Effect<A, E>) =>
    sql.withTransaction(Effect.tap(operation, () => notify));

  const writeTask = <A, E>(operation: Effect.Effect<A, E>) =>
    transact(Effect.tap(operation, () => notify));

  const taskRows = (filter: Statement.Fragment) => sql<TaskRow>`
    SELECT t.id, t.data, t.version, a.member_id, t.incarnation, t.reminder_created_at
    FROM ${tasks} t LEFT JOIN ${assignees} a ON t.id = a.task_id
    ${filter} ORDER BY t.id, a.position
  `;

  const getTask = Effect.fn(
    function* (id: string) {
      const rows = yield* taskRows(sql`WHERE t.id = ${id}`);
      const [entry] = groupTasks(rows);

      if (entry === undefined) return yield* new NotFound({ id });

      return yield* readTask(entry);
    },
    Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
  );

  const setAssignees = Effect.fn(function* (taskId: string, memberIds: ReadonlyArray<string>) {
    yield* sql`DELETE FROM ${assignees} WHERE task_id = ${taskId}`;

    yield* Effect.forEach(
      memberIds,
      (memberId, position) =>
        sql`
        INSERT INTO ${assignees} (task_id, member_id, position)
        SELECT ${taskId}, id, ${position} FROM ${members} WHERE id = ${memberId}
        RETURNING member_id
      `.pipe(
          Effect.catchTag("SqlError", (error) =>
            error.reason instanceof SqlError.ConstraintError
              ? new UnknownTaskMember({ memberId })
              : Effect.die(error),
          ),
          Effect.flatMap(([row]) =>
            row === undefined ? Effect.fail(new UnknownTaskMember({ memberId })) : Effect.void,
          ),
        ),
      { discard: true },
    );
  });

  const listTasks = () =>
    taskRows(sql``).pipe(
      Effect.flatMap((rows) => Effect.forEach(groupTasks(rows), readTask)),
      Effect.orDie,
    );

  const createTask = Effect.fn(
    function* (id: string, details: TaskDetails) {
      yield* taskWrites.create(id, yield* encodeTask(details));
      const created = Temporal.Instant.fromEpochMilliseconds(yield* Clock.currentTimeMillis);
      yield* sql`UPDATE ${tasks} SET reminder_created_at = ${created.toString()} WHERE id = ${id}`;
      yield* setAssignees(id, details.assignees);

      return yield* getTask(id);
    },
    writeTask,
    Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
  );

  const lockTask = Effect.fn(function* (id: string) {
    const lock = sql.onDialectOrElse({ pg: () => sql`FOR UPDATE`, orElse: () => sql`` });
    const [locked] = yield* sql`SELECT id FROM ${tasks} WHERE id = ${id} ${lock}`;

    if (locked === undefined) return yield* new NotFound({ id });
  });

  const getLockedTask = Effect.fn(function* (id: string) {
    yield* lockTask(id);

    return yield* getTask(id);
  });

  const preserveCycleFinish = Effect.fn(function* (task: Task) {
    if (!isAfterCompletion(task.schedule)) return;

    const rows = yield* latestCycleRows(task.id);
    const finish = cycleFinisher(task, rows);

    if (finish === undefined || finish.cycle_finished === 1) return;

    yield* sql`UPDATE ${completions} SET cycle_finished = 1 WHERE task_id = ${task.id}
      AND occurrence_key = ${finish.occurrence_key} AND part_of_day = ${finish.part_of_day}
      AND slot = ${finish.slot}`;
  });

  const updateTask = Effect.fn(
    function* (id: string, details: TaskDetails, version: string) {
      yield* preserveCycleFinish(yield* getLockedTask(id));
      yield* taskWrites.update(id, yield* encodeTask(details), version);
      yield* setAssignees(id, details.assignees);

      return yield* getTask(id);
    },
    writeTask,
    Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
  );

  const reorder = Effect.fn(
    function* (entries: TaskOrder) {
      const ordered = [...entries].sort((a, b) => (a.id < b.id ? -1 : Number(a.id > b.id)));

      for (const { id, version, position, partsOfDay, assignees } of ordered) {
        const task = yield* getLockedTask(id);

        if (task.version !== version) return yield* new Conflict({ id });

        if (position === task.position && partsOfDay === undefined && assignees === undefined)
          continue;

        if (partsOfDay !== undefined || assignees !== undefined) yield* preserveCycleFinish(task);

        const data = yield* encodeTask({
          ...task,
          position,
          partsOfDay: partsOfDay ?? task.partsOfDay,
        });

        const updated = yield* taskWrites.update(id, data, version);

        if (assignees !== undefined) yield* setAssignees(id, assignees);

        if (
          isPreparationTask(task) &&
          (assignees === undefined || Equal.equals(assignees, task.assignees)) &&
          (partsOfDay === undefined || Equal.equals(partsOfDay, task.partsOfDay))
        ) {
          yield* reorderHook.positionChanged(id, version, updated.version);
        }
      }
    },
    writeTask,
    Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
  );

  const removeTask = Effect.fn(
    function* (id: string, version: string) {
      const current = yield* getLockedTask(id);

      if (current.version !== version) return yield* new Conflict({ id });
      yield* checkPendingChoreBonuses(sql, id);
      yield* reviseRewardBalances(
        sql,
        sql`SELECT member_id FROM ${recognition}
        WHERE task_id = ${id} AND starred_at IS NOT NULL`,
      );
      yield* taskWrites.remove(id, version);
    },
    writeTask,
    Effect.catchTag("SqlError", Effect.die),
  );

  const occurrenceTaskFilter = (memberIds: ReadonlyArray<string> | undefined) =>
    memberIds === undefined
      ? sql``
      : sql`
        WHERE NOT EXISTS (SELECT 1 FROM ${assignees} a WHERE a.task_id = t.id)
           OR EXISTS (
             SELECT 1 FROM ${assignees} a WHERE a.task_id = t.id
               AND a.member_id IN (${selectIds(sql, memberIds)})
           )
      `;

  const completionRows = (taskId: string, filter: Statement.Fragment) => sql<CompletionRow>`
    SELECT occurrence_key, part_of_day, slot, completed_by, status, at, local_day, cycle_finished
    FROM ${completions} WHERE task_id = ${taskId} AND ${filter}
  `;

  const cycleKeys = sql`occurrence_key BETWEEN '0000-01-01' AND '9999-12-31'`;

  const latestCycleRows = (taskId: string) =>
    completionRows(
      taskId,
      sql`occurrence_key = (
        SELECT MAX(occurrence_key) FROM ${completions}
        WHERE task_id = ${taskId} AND ${cycleKeys}
      )`,
    );

  const rangedCycleRows = (taskId: string, { from, to, timeZone, projection }: OccurrenceRange) => {
    const recorded = sql`at_ms >= ${millisecondBound(from)} AND at_ms < ${millisecondBound(to)}`;

    const wanted =
      projection === "calendar"
        ? sql`(${recorded} OR occurrence_key BETWEEN ${from.toZonedDateTimeISO(timeZone).toPlainDate().toString()}
          AND ${to.subtract({ nanoseconds: 1 }).toZonedDateTimeISO(timeZone).toPlainDate().toString()})`
        : recorded;

    return sql<CompletionRow>`
      ${latestCycleRows(taskId)}
      UNION
      ${completionRows(taskId, sql`${wanted} AND ${cycleKeys}`)}
    `;
  };

  const readOccurrenceSnapshot = <A, E>(effect: Effect.Effect<A, E>) =>
    sql.withTransaction(effect).pipe(
      Effect.provideService(
        SqlClient.BeginTransaction,
        sql.onDialectOrElse({
          pg: () => "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
          orElse: () => "BEGIN",
        }),
      ),
      Effect.catchTag("SqlError", Effect.die),
    );

  const readOccurrenceGroups = Effect.fnUntraced(
    function* (
      range: OccurrenceRange,
      memberIds: ReadonlyArray<string> | undefined,
      acceptsTask?: (task: Task) => boolean,
      taskId?: string,
    ) {
      if (range.from.equals(range.to)) return [];

      const now = Temporal.Instant.fromEpochMilliseconds(yield* Clock.currentTimeMillis);

      const rows = yield* taskRows(
        taskId === undefined ? occurrenceTaskFilter(memberIds) : sql`WHERE t.id = ${taskId}`,
      );

      const groups = yield* Effect.forEach(
        groupTasks(rows),
        Effect.fnUntraced(function* (entry) {
          const task = yield* readTask(entry);

          if (acceptsTask?.(task) === false) return undefined;

          const { keys, project } = yield* Effect.fromResult(
            planTaskOccurrences(task, range, now, memberIds),
          );

          if (keys?.length === 0) return undefined;

          const rows = yield* keys === undefined
            ? rangedCycleRows(task.id, range)
            : completionRows(task.id, sql`occurrence_key IN (${selectIds(sql, keys)})`);

          return {
            task,
            incarnation: entry.row.incarnation,
            reminderCreatedAt: entry.row.reminder_created_at,
            occurrences: project(rows),
          };
        }),
      );

      return groups.filter(Predicate.isNotUndefined);
    },
    Effect.catchTag("SchemaError", Effect.die),
  );

  const reminderOccurrences = Effect.fn(function* ({
    from,
    to,
    timeZone,
  }: typeof TaskOccurrenceQuery.Type) {
    const range = yield* Effect.fromResult(occurrenceRange(from, to, timeZone));
    const groups = yield* readOccurrenceGroups(range, undefined);

    return groups.flatMap(({ incarnation, reminderCreatedAt, occurrences }) =>
      occurrences.map((occurrence) => ({ incarnation, reminderCreatedAt, occurrence })),
    );
  }, readOccurrenceSnapshot);

  const readPositionedOccurrences = Effect.fn(function* (
    ...args: Parameters<typeof readOccurrenceGroups>
  ) {
    const groups = yield* readOccurrenceGroups(...args);

    return groups.flatMap(({ task, occurrences }) =>
      occurrences.map((occurrence) => ({
        occurrence,
        position: task.position,
        taskVersion: task.version,
      })),
    );
  });

  const readVersionedOccurrences = Effect.fnUntraced(function* (
    range: OccurrenceRange,
    memberIds: ReadonlyArray<string> | undefined,
    acceptsTask?: (task: Task) => boolean,
  ) {
    const groups = yield* readOccurrenceGroups(range, memberIds, acceptsTask);

    const entries = yield* Effect.forEach(
      groups,
      Effect.fnUntraced(function* ({ task, occurrences }) {
        if (occurrences.length === 0) return [];

        const taskVersion = yield* observedTaskVersion(task);
        const keys = [...new Set(occurrences.map((occurrence) => occurrence.occurrenceKey))];
        const versions = yield* revisions.versions(task.id, keys);

        return occurrences.map((occurrence) => ({
          position: task.position,
          occurrence: {
            ...occurrence,
            taskVersion,
            slots: occurrence.slots.map((slot) => {
              const key = slotVersion(task.id, {
                occurrence_key: occurrence.occurrenceKey,
                part_of_day: occurrence.partOfDay ?? "",
                slot: slot.memberId ?? "",
              });

              return { ...slot, slotVersion: versions.get(key) ?? key };
            }),
          } satisfies VersionedTaskOccurrence,
        }));
      }),
    );

    return entries.flat();
  });

  const occurrences = Effect.fn(function* ({
    from,
    to,
    timeZone,
    members,
    ...options
  }: typeof TaskOccurrenceQuery.Type) {
    const range = yield* Effect.fromResult(occurrenceRange(from, to, timeZone));
    const entries = yield* readVersionedOccurrences({ ...range, ...options }, members);

    return entries.sort(compareOccurrences).map(({ occurrence }) => occurrence);
  }, readOccurrenceSnapshot);

  const routine = Effect.fn(function* (query: typeof TaskRoutineQuery.Type) {
    const { day, memberId, timeZone } = query;
    const [member] = yield* sql`SELECT id FROM ${members} WHERE id = ${memberId}`;

    if (member === undefined) return yield* new NotFound({ id: memberId });

    const entries = yield* readVersionedOccurrences(
      occurrenceDayRange(day, timeZone),
      [memberId],
      (task) => task.completion === "each" && task.assignees.includes(memberId),
    );

    return projectRoutine(query, entries);
  }, readOccurrenceSnapshot);

  const preparationOccurrences = (range: OccurrenceRange, taskId?: string) =>
    readPositionedOccurrences(range, undefined, isPreparationTask, taskId).pipe(
      Effect.catchTag("InvalidTaskRequest", Effect.die),
    );

  const recordOnceSlotTransition = (
    task: Task,
    occurrenceKey: string,
    part: CompletionRow["part_of_day"],
    slot: string,
    preparation: PreparationCompletionWrite | undefined,
  ) =>
    occurrenceKey === "once" && slot !== "" && isPreparationTask(task)
      ? sql`INSERT INTO ${onceSlotRevisions} (task_id, part_of_day, member_id, version, operation_id, operation_request)
        VALUES (${task.id}, ${part}, ${slot}, ${preparation?.version ?? SecureRandom.uuidV4Unsafe()},
          ${preparation?.operationId ?? null}, ${preparation?.request ?? null})
        ON CONFLICT (task_id, part_of_day, member_id) DO UPDATE SET version = excluded.version,
          operation_id = excluded.operation_id, operation_request = excluded.operation_request`.pipe(
          Effect.asVoid,
        )
      : Effect.void;

  const checkCompletionGuard = Effect.fn(function* (
    task: Task,
    key: SlotKey,
    memberId: TaskCompletionTarget["memberId"],
    zone: string,
    status: TaskCompletion["status"] | undefined,
    expectedPersonalSlot: string | undefined,
    guard: TaskCompletionGuard,
  ): Effect.fn.Return<CompletionOperation | undefined, Conflict | SqlError.SqlError> {
    const stale = new Conflict({ id: task.id });

    const actor = memberId ?? null;
    const memberIds = new Set(task.assignees);

    if (actor !== null) memberIds.add(actor);

    const current =
      memberIds.size === 0
        ? []
        : yield* sql<{ readonly id: string; readonly version: string }>`
          SELECT m.id, m.version FROM ${members} m WHERE m.id IN (${selectIds(sql, [...memberIds])})
          ORDER BY m.id ${memberShare}
        `;

    const actorVersion = actor === null ? null : current.find(({ id }) => id === actor)?.version;

    if (current.length !== memberIds.size || actorVersion !== guard.actorVersion)
      return yield* stale;

    const revision = yield* revisions.get(task.id, key);

    const signature = yield* fingerprint([
      task.id,
      key.occurrence_key,
      key.part_of_day,
      key.slot,
      { memberId },
      zone,
      status ?? null,
      expectedPersonalSlot ?? null,
      guard.taskVersion,
      guard.slotVersion,
      guard.actorVersion,
    ]);

    if (revision?.operation_id === guard.operationId) {
      if (revision.operation_request !== signature) return yield* stale;

      return undefined;
    }

    if (slotVersion(task.id, key, revision?.version) !== guard.slotVersion) return yield* stale;

    return { id: guard.operationId, signature };
  });

  const applyCompletion = Effect.fn(
    function* (
      task: Task,
      target: TaskCompletionTarget,
      zone: string,
      status: TaskCompletion["status"] | undefined,
      { expectedPersonalSlot, preparation, guard }: CompletionOptions,
    ) {
      const { taskId, occurrenceKey, partOfDay, memberId } = target;

      if (guard !== undefined && (yield* observedTaskVersion(task)) !== guard.taskVersion)
        return yield* new Conflict({ id: taskId });

      const resolvedSlot = completionSlot(task, target);

      if (
        expectedPersonalSlot !== undefined &&
        (memberId !== expectedPersonalSlot ||
          Result.getOrUndefined(resolvedSlot) !== expectedPersonalSlot)
      )
        return yield* new Conflict({ id: taskId });

      const slot = yield* Effect.fromResult(resolvedSlot);
      const part = partOfDay ?? "";
      const actor = slot === "" ? (memberId ?? null) : slot;
      const key: SlotKey = { occurrence_key: occurrenceKey, part_of_day: part, slot };

      if (isAfterCompletion(task.schedule)) {
        if (!isCycleDate(occurrenceKey)) return yield* invalidCycle();
      } else if (!(yield* Effect.fromResult(validCompletionKey(task, occurrenceKey, [], zone)))) {
        return yield* invalidCycle();
      }

      const operation =
        guard === undefined
          ? undefined
          : yield* checkCompletionGuard(
              task,
              key,
              memberId,
              zone,
              status,
              expectedPersonalSlot,
              guard,
            );

      if (guard !== undefined && operation === undefined) return false;

      if (preparation === undefined) yield* requireHouseholdTimeZone(sql, zone);

      const record = Effect.fnUntraced(function* (changed: boolean) {
        if (changed || operation !== undefined) {
          const version = preparation?.version ?? SecureRandom.uuidV4Unsafe();
          yield* revisions.set(taskId, key, version, operation);
        }

        if (changed) yield* recordOnceSlotTransition(task, occurrenceKey, part, slot, preparation);

        return changed || operation !== undefined;
      });

      const targetRows = completionRows(
        taskId,
        sql`occurrence_key = ${occurrenceKey} AND part_of_day = ${part} AND slot = ${slot}`,
      );

      const rows = yield* isAfterCompletion(task.schedule)
        ? sql<CompletionRow>`${latestCycleRows(taskId)} UNION ${targetRows}`
        : targetRows;

      const existing = rows.find(
        (row) =>
          row.occurrence_key === occurrenceKey && row.part_of_day === part && row.slot === slot,
      );

      const repeated =
        existing !== undefined && existing.status === status && existing.completed_by === actor;

      if (
        isAfterCompletion(task.schedule) &&
        (existing === undefined || (status !== undefined && (guard !== undefined || !repeated)))
      ) {
        const valid = yield* Effect.fromResult(validCompletionKey(task, occurrenceKey, rows, zone));

        if (!valid)
          return yield* guard === undefined ? invalidCycle() : new Conflict({ id: taskId });
      }

      const reviseSlotBalance = () =>
        reviseRewardBalances(
          sql,
          sql`SELECT member_id FROM ${recognition}
          WHERE task_id = ${taskId} AND occurrence_key = ${occurrenceKey}
          AND part_of_day = ${part} AND member_id = ${slot} AND starred_at IS NOT NULL`,
        );

      if (status === undefined) {
        if (
          isAfterCompletion(task.schedule) &&
          rows.some((row) => row.occurrence_key > occurrenceKey)
        ) {
          return yield* new Conflict({ id: taskId });
        }

        if (existing !== undefined && isAfterCompletion(task.schedule)) {
          yield* sql`UPDATE ${completions} SET cycle_finished = 0 WHERE task_id = ${taskId}
            AND occurrence_key = ${occurrenceKey} AND cycle_finished = 1`;
        }

        if (existing !== undefined) {
          if (slot !== "" && existing.status === "done") yield* reviseSlotBalance();

          yield* sql`DELETE FROM ${completions} WHERE task_id = ${taskId}
            AND occurrence_key = ${occurrenceKey} AND part_of_day = ${part} AND slot = ${slot}`;
        }

        return yield* record(existing !== undefined);
      }

      if (repeated) return yield* record(false);

      const reviewable = status === "done" && slot !== "";

      if (actor !== null && guard === undefined) {
        const lock = reviewable ? memberKeyShare : sql``;

        const assignment = reviewable
          ? sql`JOIN ${assignees} a ON a.member_id = m.id AND a.task_id = ${taskId}`
          : sql``;

        const [member] =
          yield* sql`SELECT m.id FROM ${members} m ${assignment} WHERE m.id = ${actor} ${lock}`;

        if (member === undefined) return yield* new UnknownTaskMember({ memberId: actor });
      }

      const atMs = preparation?.atMs ?? (yield* Clock.currentTimeMillis);
      const at = Temporal.Instant.fromEpochMilliseconds(atMs);
      const localDay = at.toZonedDateTimeISO(zone).toPlainDate().toString();

      yield* preserveCycleFinish(task);

      yield* sql`
        INSERT INTO ${completions} (task_id, occurrence_key, part_of_day, slot, completed_by, status, at, at_ms, local_day)
        VALUES (${taskId}, ${occurrenceKey}, ${part}, ${slot}, ${actor}, ${status}, ${at.toString()}, ${atMs}, ${localDay})
        ON CONFLICT (task_id, occurrence_key, part_of_day, slot) DO UPDATE
        SET completed_by = excluded.completed_by, status = excluded.status,
            at = excluded.at, at_ms = excluded.at_ms, local_day = excluded.local_day
      `;

      if (reviewable) {
        const completionVersion = SecureRandom.uuidV4Unsafe();
        yield* sql`INSERT INTO ${recognition} (
          task_id, occurrence_key, part_of_day, member_id, completion_version, recognition_version
        ) VALUES (${taskId}, ${occurrenceKey}, ${part}, ${slot},
          ${completionVersion}, ${SecureRandom.uuidV4Unsafe()})`;
        yield* recordAllowanceCompletion(sql, task, key, at.toString(), zone, completionVersion);
      } else if (slot !== "" && existing?.status === "done") {
        yield* reviseSlotBalance();
        yield* sql`DELETE FROM ${recognition} WHERE task_id = ${taskId}
          AND occurrence_key = ${occurrenceKey} AND part_of_day = ${part} AND member_id = ${slot}`;
      }

      yield* preserveCycleFinish(task);

      return yield* record(true);
    },
    Effect.catchTag("SqlError", Effect.die),
  );

  const writeCompletion = Effect.fn(
    function* (
      target: TaskCompletionTarget,
      zone: string,
      status: TaskCompletion["status"] | undefined,
      expectedPersonalSlot: string | undefined,
      guard: TaskCompletionGuard | undefined,
    ) {
      const apply = Effect.gen(function* () {
        const task = yield* getLockedTask(target.taskId);

        const shouldNotify = yield* applyCompletion(task, target, zone, status, {
          expectedPersonalSlot,
          guard,
        });

        if (shouldNotify) yield* notify;
      });

      return yield* guard === undefined
        ? apply
        : apply.pipe(Effect.catchTag("NotFound", () => new Conflict({ id: target.taskId })));
    },
    transact,
    Effect.catchTag("SqlError", Effect.die),
  );

  const complete = (
    payload: TaskCompletion,
    zone: string,
    expectedPersonalSlot?: string,
    guard?: TaskCompletionGuard,
  ) =>
    writeCompletion(payload, zone, payload.status, expectedPersonalSlot, guard).pipe(
      Effect.as(payload),
    );

  const undo = (
    target: TaskCompletionTarget,
    zone: string,
    expectedPersonalSlot?: string,
    guard?: TaskCompletionGuard,
  ) => writeCompletion(target, zone, undefined, expectedPersonalSlot, guard);

  /** The preparation store locks the task, member and board zone before sampling the completion time. */
  const applyPreparationCompletion = (
    task: Task,
    {
      target,
      timeZone,
      status,
    }: {
      readonly target: TaskCompletionTarget & { readonly memberId: string };
      readonly timeZone: string;
      readonly status: "done" | "pending";
    },
    preparation: PreparationCompletionWrite,
  ) =>
    applyCompletion(task, target, timeZone, status === "pending" ? undefined : status, {
      expectedPersonalSlot: target.memberId,
      preparation,
    }).pipe(Effect.tap(() => notify));

  const recognitionRows = (filter: Statement.Fragment) => sql<RecognitionRow>`
    SELECT r.task_id, r.occurrence_key, r.part_of_day, r.member_id, r.completion_version,
      r.recognition_version, r.previous_recognition_version, r.starred_at, c.at
    ${reviewableCompletions} ${filter}
  `;

  const listRecognition = ({ taskId, memberId }: TaskRecognitionQuery) =>
    recognitionRows(sql`
      ${taskId === undefined ? sql`` : sql`AND r.task_id = ${taskId}`}
      ${memberId === undefined ? sql`` : sql`AND r.member_id = ${memberId}`}
      ORDER BY c.at_ms DESC, r.task_id, r.occurrence_key, r.part_of_day, r.member_id
    `).pipe(
      Effect.map((rows) => rows.map(readRecognition)),
      Effect.mapError(() => new DatabaseUnavailable()),
    );

  const setRecognition = Effect.fn(
    function* ({
      taskId,
      occurrenceKey,
      partOfDay,
      memberId,
      completionVersion,
      recognitionVersion,
      starred,
    }: TaskRecognitionWrite) {
      yield* lockTask(taskId);

      const [member] =
        yield* sql`SELECT m.id FROM ${members} m WHERE m.id = ${memberId} ${memberKeyShare}`;

      if (member === undefined) return yield* new Conflict({ id: taskId });

      const target = sql`r.task_id = ${taskId} AND r.occurrence_key = ${occurrenceKey}
        AND r.part_of_day = ${partOfDay ?? ""} AND r.member_id = ${memberId}
        AND r.completion_version = ${completionVersion}`;

      const [row] = yield* recognitionRows(sql`AND ${target}`);

      if (row === undefined) return yield* new Conflict({ id: taskId });

      const unchanged = (row.starred_at !== null) === starred;
      const replay = unchanged && row.previous_recognition_version === recognitionVersion;

      if (row.recognition_version !== recognitionVersion && !replay) {
        return yield* new Conflict({ id: taskId });
      }

      if (unchanged) return readRecognition(row);

      const starredAt = starred
        ? Temporal.Instant.fromEpochMilliseconds(yield* Clock.currentTimeMillis).toString()
        : null;

      const version = SecureRandom.uuidV4Unsafe();

      yield* sql`UPDATE ${recognition} AS r SET starred_at = ${starredAt},
        previous_recognition_version = recognition_version, recognition_version = ${version}
        WHERE ${target}`;
      yield* reviseRewardBalances(sql, sql`${memberId}`);
      yield* notify;

      return readRecognition({ ...row, recognition_version: version, starred_at: starredAt });
    },
    transact,
    Effect.catchTag("SqlError", () => new DatabaseUnavailable()),
  );

  const listViews = () =>
    sql<VersionedRow>`SELECT id, data, version FROM ${views} ORDER BY id`.pipe(
      Effect.flatMap((rows) => Effect.forEach(rows, readView)),
      Effect.map((items) => items.sort((a, b) => a.position - b.position)),
      Effect.orDie,
    );

  const createView = Effect.fn(
    function* (id: string, details: TaskViewDetails) {
      return yield* readView(yield* viewWrites.create(id, yield* encodeView(details)));
    },
    write,
    Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
  );

  const updateView = Effect.fn(
    function* (id: string, details: TaskViewDetails, version: string) {
      return yield* readView(yield* viewWrites.update(id, yield* encodeView(details), version));
    },
    write,
    Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
  );

  const removeView = (id: string, version: string) =>
    write(viewWrites.remove(id, version)).pipe(Effect.catchTag("SqlError", Effect.die));

  return {
    listTasks,
    getTask,
    createTask,
    updateTask,
    reorder,
    removeTask,
    occurrences,
    preparationOccurrences,
    reminderOccurrences,
    getLockedTask,
    routine,
    streaks: (query: TaskStreaksQuery) => readTaskStreaks(sql, query),
    complete,
    undo,
    applyPreparationCompletion,
    listRecognition,
    setRecognition,
    listViews,
    createView,
    updateView,
    removeView,
  };
});

export class TaskStore extends Context.Service<TaskStore, Effect.Success<typeof makeTaskStore>>()(
  "@fridgedoor/server/TaskStore",
) {
  static readonly layer = Layer.effect(TaskStore, makeTaskStore).pipe(
    Layer.provide(Digest.layerWebCrypto),
  );
}
