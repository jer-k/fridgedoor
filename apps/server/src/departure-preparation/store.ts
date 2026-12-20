import { Event, instant, recurrenceKey } from "@fridgedoor/calendar/model";
import { calendarTables, selectIds } from "@fridgedoor/calendar/sql";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import {
  InvalidPreparationRequest,
  PreparationAvailable,
  PreparationChoicesAvailable,
  PreparationUnavailable,
  type PreparationChange,
  type PreparationChecklist,
  type PreparationChoice,
  type PreparationChoicesQuery,
  type PreparationCompletion,
  type PreparationDeparture,
  type PreparationItem,
  type PreparationListQuery,
  type PreparationTarget,
  type PreparationUnavailableReason,
} from "@fridgedoor/domain/departure-preparation";
import { TaskDetails, type PartOfDay } from "@fridgedoor/domain/tasks";
import { Clock, Context, Effect, Layer, Predicate, Schema, Struct } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, type Statement } from "effect/sql";
import { CalendarNamespace } from "../database.ts";
import { HouseholdCalendarStore } from "../calendars/store.ts";
import {
  departurePreparationLinksTable,
  departurePreparationTable,
  eventTravelTable,
  membersTable,
  taskCompletionsTable,
  taskOnceSlotRevisionsTable,
  tasksTable,
} from "../migrations/index.ts";
import { rewardTransaction } from "../rewards/write.ts";
import { preparationLinks } from "./links.ts";
import { occurrenceRange } from "../tasks/occurrences.ts";
import { requireHouseholdTimeZone } from "../household-time-zone/store.ts";
import { TaskReorderHook, TaskStore } from "../tasks/store.ts";
import { HouseholdChanges } from "../changes/household-changes.ts";

type EventKey = { readonly calendarId: string; readonly uid: string };

type Choice = typeof PreparationChoice.Type;

type Target = typeof PreparationTarget.Type;

type Checklist = typeof PreparationChecklist.Type;

type DepartureDetails = Pick<Checklist, "departure" | "eventVersion" | "travelVersion">;

type Departure = typeof PreparationDeparture.Type;

type Item = typeof PreparationItem.Type;

type Change = typeof PreparationChange.Type.change;

interface EventRow {
  readonly event_data: string;
  readonly event_version: string;
  readonly travel_minutes: number | null;
  readonly travel_version: string | null;
  readonly has_exceptions: boolean | number;
  readonly version: string | null;
  readonly previous_version: string | null;
  readonly last_change: string | null;
  readonly last_link_id: string | null;
}

interface LinkRow {
  readonly id: string;
  readonly task_id: string;
  readonly task_version: string;
  readonly member_id: string;
  readonly member_version: string;
  readonly part_of_day: PartOfDay | "";
}

interface CompletionRow {
  readonly status: Item["status"] | null;
  readonly slot_version: string | null;
}

interface ChecklistRow extends LinkRow, CompletionRow {
  readonly event_data: string;
  readonly event_version: string;
  readonly travel_version: string;
  readonly travel_minutes: number;
  readonly task_data: string;
}

const readEvent = Schema.decodeSync(Schema.fromJsonString(Event));

const readTitle = Schema.decodeSync(
  Schema.fromJsonString(TaskDetails.mapFields(Struct.pick(["title"]))),
);

const instantNow = Effect.map(Clock.currentTimeMillis, Temporal.Instant.fromEpochMilliseconds);

const millisecondBound = (at: Temporal.Instant) =>
  at.round({ smallestUnit: "millisecond", roundingMode: "ceil" }).epochMilliseconds;

const slotKey = (taskId: string, partOfDay: PartOfDay | "", memberId: string) =>
  JSON.stringify([taskId, partOfDay, memberId]);

const isLink = Predicate.isTagged("Link");

const isUnavailable = Predicate.isTagged("Unavailable");

const changeKey = (change: Change) => {
  if (!isLink(change)) return JSON.stringify([change._tag, change.linkId]);

  const { taskId, partOfDay, memberId, taskVersion, memberVersion } = change.target;

  return JSON.stringify([
    change._tag,
    taskId,
    partOfDay,
    memberId,
    taskVersion,
    memberVersion,
    change.timeZone,
  ]);
};

const completionRequestKey = (
  linkId: string,
  {
    eventVersion,
    travelVersion,
    target,
    observed,
    status,
    timeZone,
  }: typeof PreparationCompletion.Type,
) =>
  JSON.stringify([
    linkId,
    eventVersion,
    travelVersion,
    target.taskId,
    target.taskVersion,
    target.occurrenceKey,
    target.partOfDay,
    target.memberId,
    target.memberVersion,
    observed.status,
    observed.slotVersion,
    status,
    timeZone,
  ]);

function asDeparture(event: Event, travelMinutes: number): Departure {
  const start = instant(event.start, "UTC");

  return {
    calendarId: event.calendarId,
    uid: event.uid,
    recurrenceKey: recurrenceKey(event.start),
    title: event.title,
    startInstant: start.toString(),
    departureInstant: start.subtract({ minutes: travelMinutes }).toString(),
    travelMinutes,
  };
}

function unsupportedEvent(
  event: Event,
  row: EventRow,
): typeof PreparationUnavailableReason.Type | undefined {
  if (event.status === "cancelled") return "cancelled";

  if (
    event.rrule !== undefined ||
    event.rdates?.length ||
    event.exdates?.length ||
    row.has_exceptions ||
    event.extra?.properties?.some(([name]) => name.toLowerCase() === "recurrence-id")
  )
    return "recurring";

  if (Predicate.isTagged(event.start, "Date")) return "allDay";

  if (Predicate.isTagged(event.start, "Floating")) return "floatingTime";

  if (Predicate.isTagged(event.start, "ZonedDateTime")) {
    try {
      Temporal.PlainDateTime.from(event.start.value).toZonedDateTime(event.start.timeZone, {
        disambiguation: "reject",
      });
    } catch (error) {
      if (error instanceof RangeError) return "ambiguousTime";
      throw error;
    }
  }

  if (row.travel_minutes === null) return "noTravel";

  return undefined;
}

const slotState = (row: CompletionRow) =>
  ({
    status: row.status ?? "pending",
    slotVersion: row.slot_version,
  }) as const;

function toItem(row: ChecklistRow): Item {
  return {
    target: {
      taskId: row.task_id,
      occurrenceKey: "once",
      partOfDay: row.part_of_day || null,
      memberId: row.member_id,
      taskVersion: row.task_version,
      memberVersion: row.member_version,
    },
    ...readTitle(row.task_data),
    linkId: row.id,
    ...slotState(row),
  };
}

function checklist(
  { departure, eventVersion, travelVersion }: DepartureDetails,
  items: ReadonlyArray<Item>,
): Checklist {
  const progress = { pending: 0, done: 0, skipped: 0 };

  for (const item of items) progress[item.status]++;

  return { departure, eventVersion, travelVersion, items, progress };
}

const makeDeparturePreparation = Effect.gen(function* () {
  const sql = (yield* SqlClient.SqlClient).withoutTransforms();
  const namespace = yield* CalendarNamespace;
  const { notify } = yield* HouseholdChanges;
  const taskStore = yield* TaskStore;
  const householdCalendars = yield* HouseholdCalendarStore;
  const names = yield* calendarTables({ tablePrefix: namespace }).pipe(Effect.orDie);
  const events = sql(names.events);
  const overrides = sql(names.overrides);
  const remote = sql(names.remoteEvents);
  const travel = sql(eventTravelTable);
  const plans = sql(departurePreparationTable);
  const links = sql(departurePreparationLinksTable);
  const tasks = sql(tasksTable);
  const members = sql(membersTable);
  const completions = sql(taskCompletionsTable);
  const onceSlotRevisions = sql(taskOnceSlotRevisionsTable);
  const transact = rewardTransaction(sql);

  const readSnapshot = <A, E>(effect: Effect.Effect<A, E>) =>
    sql.withTransaction(effect).pipe(
      Effect.provideService(
        SqlClient.BeginTransaction,
        sql.onDialectOrElse({
          pg: () => "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
          orElse: () => "BEGIN",
        }),
      ),
    );

  const eventFilter = ({ calendarId, uid }: EventKey) =>
    sql`p.calendar_id = ${calendarId} AND p.uid = ${uid}`;

  const liveLinks = sql`
    ${preparationLinks(sql, names.events)}
    JOIN ${tasks} a ON a.id = l.task_id AND a.version = l.task_version
  `;

  const checklistSlots = sql`
    ${liveLinks}
    LEFT JOIN ${completions} c ON c.task_id = l.task_id AND c.occurrence_key = 'once'
      AND c.part_of_day = l.part_of_day AND c.slot = l.member_id
    LEFT JOIN ${onceSlotRevisions} s ON s.task_id = l.task_id AND s.part_of_day = l.part_of_day
      AND s.member_id = l.member_id
  `;

  const readChecklist = (filter: Statement.Fragment) => sql<ChecklistRow>`
    SELECT l.id, l.task_id, l.task_version, l.member_id, l.member_version, l.part_of_day,
      e.data AS event_data, p.event_version, p.travel_version, t.travel_minutes,
      a.data AS task_data, c.status, s.version AS slot_version
    ${checklistSlots}
    WHERE p.namespace = ${namespace} AND ${filter}
    ORDER BY p.departure_ms, p.calendar_id, p.uid, l.task_id, l.part_of_day, l.member_id
  `;

  const readEventRow = Effect.fn(function* ({ calendarId, uid }: EventKey) {
    const [row] = yield* sql<EventRow>`
      SELECT e.data AS event_data, e.version AS event_version, t.travel_minutes,
        t.version AS travel_version, p.version, p.previous_version, p.last_change, p.last_link_id,
        (EXISTS (SELECT 1 FROM ${overrides} o WHERE o.calendar_id = e.calendar_id AND o.uid = e.uid)
          OR EXISTS (SELECT 1 FROM ${remote} r WHERE r.calendar_id = e.calendar_id AND r.uid = e.uid
            AND r.remote_id <> r.series_id)) AS has_exceptions
      FROM ${events} e
      LEFT JOIN ${travel} t ON t.namespace = ${namespace} AND t.calendar_id = e.calendar_id AND t.uid = e.uid
      LEFT JOIN ${plans} p ON p.namespace = t.namespace AND p.calendar_id = t.calendar_id
        AND p.uid = t.uid AND p.event_version = e.version AND p.travel_version = t.version
      WHERE e.calendar_id = ${calendarId} AND e.uid = ${uid}
    `;

    if (row === undefined) return yield* new NotFound({ id: uid });

    return row;
  });

  const scope = (row: EventRow, now: Temporal.Instant) => {
    const event = readEvent(row.event_data);
    const reason = unsupportedEvent(event, row);

    if (reason !== undefined || row.travel_minutes === null || row.travel_version === null) {
      return PreparationUnavailable.make({ reason: reason ?? "noTravel" });
    }

    const departure = asDeparture(event, row.travel_minutes);

    return {
      departure,
      canLink: Temporal.Instant.compare(now, departure.departureInstant) < 0,
      eventVersion: row.event_version,
      travelVersion: row.travel_version,
      version: row.version,
    } as const;
  };

  const get = Effect.fn(function* (key: EventKey) {
    const row = yield* readEventRow(key);
    const current = scope(row, yield* instantNow);

    if (isUnavailable(current)) return current;

    const rows = yield* readChecklist(eventFilter(key));

    return PreparationAvailable.make({
      ...current,
      ...checklist(current, rows.map(toItem)),
    });
  }, readSnapshot);

  const slotFilter = (target: Target) => sql`
    l.task_id = ${target.taskId} AND l.part_of_day = ${target.partOfDay ?? ""}
      AND l.member_id = ${target.memberId}
  `;

  const choices = Effect.fn(function* (key: EventKey, query: typeof PreparationChoicesQuery.Type) {
    const row = yield* readEventRow(key);
    const now = yield* instantNow;
    const current = scope(row, now);

    if (isUnavailable(current)) return current;

    const { departure, ...preconditions } = current;
    const result: Array<Choice> = [];

    if (!current.canLink || query.members?.length === 0)
      return PreparationChoicesAvailable.make({ ...preconditions, choices: result });

    const memberFilter =
      query.members === undefined ? sql`` : sql`WHERE id IN (${selectIds(sql, query.members)})`;

    const eligibleMembers = yield* sql<{ id: string; version: string }>`
      SELECT id, version FROM ${members} ${memberFilter}
    `;

    const active = yield* sql<Pick<LinkRow, "task_id" | "part_of_day" | "member_id">>`
      SELECT l.task_id, l.part_of_day, l.member_id ${liveLinks} WHERE p.namespace = ${namespace}
    `;

    const linked = new Set(
      active.map((entry) => slotKey(entry.task_id, entry.part_of_day, entry.member_id)),
    );

    const memberVersions = new Map(eligibleMembers.map(({ id, version }) => [id, version]));

    const entries = yield* taskStore.preparationOccurrences({
      from: now,
      to: Temporal.Instant.from(departure.departureInstant),
      timeZone: query.timeZone,
    });

    for (const { occurrence, taskVersion } of entries) {
      const { taskId, partOfDay, title } = occurrence;

      for (const { memberId, status } of occurrence.slots) {
        if (memberId === null || (status !== "pending" && status !== "late")) continue;

        const memberVersion = memberVersions.get(memberId);

        if (memberVersion === undefined || linked.has(slotKey(taskId, partOfDay ?? "", memberId)))
          continue;

        result.push({
          target: {
            taskId,
            occurrenceKey: "once",
            partOfDay,
            memberId,
            taskVersion,
            memberVersion,
          },
          title,
        });
      }
    }

    return PreparationChoicesAvailable.make({ ...preconditions, choices: result });
  }, readSnapshot);

  const list = Effect.fn(function* (query: typeof PreparationListQuery.Type) {
    const range = yield* Effect.fromResult(
      occurrenceRange(query.from, query.to, query.timeZone),
    ).pipe(Effect.mapError(({ message }) => new InvalidPreparationRequest({ message })));

    if (range.from.equals(range.to)) return [];

    const { calendars, members: owners, assignees } = query;

    const calendarScope =
      owners !== undefined
        ? householdCalendars.calendarsFor(owners, calendars)
        : calendars === undefined
          ? undefined
          : selectIds(sql, calendars);

    const calendarFilter =
      calendarScope === undefined ? sql`` : sql`AND p.calendar_id IN (${calendarScope})`;

    const assigneeFilter =
      assignees === undefined ? sql`` : sql`AND l.member_id IN (${selectIds(sql, assignees)})`;

    const rows = yield* readChecklist(sql`
      p.departure_ms >= ${millisecondBound(range.from)} AND p.departure_ms < ${millisecondBound(range.to)}
      ${calendarFilter} ${assigneeFilter}
    `);

    const groups = new Map<string, DepartureDetails & { items: Array<Item> }>();

    for (const row of rows) {
      const event = readEvent(row.event_data);
      const key = JSON.stringify([event.calendarId, event.uid]);
      const entry = groups.get(key);

      if (entry === undefined) {
        groups.set(key, {
          departure: asDeparture(event, row.travel_minutes),
          eventVersion: row.event_version,
          travelVersion: row.travel_version,
          items: [toItem(row)],
        });
      } else {
        entry.items.push(toItem(row));
      }
    }

    return Array.from(groups.values(), (entry) => checklist(entry, entry.items));
  });

  /** Match travel writes by locking the event before reading departure or link revisions. */
  const lockEvent = Effect.fn(function* ({ calendarId, uid }: EventKey) {
    const lock = sql.onDialectOrElse({ pg: () => sql`FOR UPDATE`, orElse: () => sql`` });

    const [event] = yield* sql`SELECT uid FROM ${events}
      WHERE calendar_id = ${calendarId} AND uid = ${uid} ${lock}`;

    if (event === undefined) return yield* new NotFound({ id: uid });
  });

  /** Called inside the event write transaction. A link writer takes this same lock before changing the checklist. */
  const requireReviewedVersion = Effect.fn(function* (key: EventKey, expected: string | null) {
    yield* lockEvent(key);
    const row = yield* readEventRow(key);

    if (row.version !== expected) return yield* new Conflict({ id: key.uid });
  });

  /** Serialize writes to this task and keep the selected member revision stable until commit. */
  const lockTargetTask = Effect.fn(function* (target: Target) {
    const { taskId, taskVersion, memberId, memberVersion } = target;
    const stale = new Conflict({ id: taskId });

    const task = yield* taskStore
      .getLockedTask(taskId)
      .pipe(Effect.catchTag("NotFound", () => stale));

    if (task.version !== taskVersion) return yield* stale;

    const lock = sql.onDialectOrElse({ pg: () => sql`FOR SHARE`, orElse: () => sql`` });

    const [member] = yield* sql`SELECT id FROM ${members}
      WHERE id = ${memberId} AND version = ${memberVersion} ${lock}`;

    if (member === undefined) return yield* stale;

    return task;
  });

  const validateSlot = Effect.fn(function* (
    target: Target,
    departure: Departure,
    timeZone: string,
  ) {
    const { taskId, memberId, partOfDay } = target;
    const stale = new Conflict({ id: taskId });
    const task = yield* lockTargetTask(target);
    yield* requireHouseholdTimeZone(sql, timeZone);

    const now = yield* instantNow;
    const to = Temporal.Instant.from(departure.departureInstant);

    if (Temporal.Instant.compare(now, to) >= 0) return yield* new Conflict({ id: departure.uid });

    if (
      !Predicate.isTagged(task.schedule, "Once") ||
      task.completion !== "each" ||
      !task.assignees.includes(memberId)
    ) {
      return yield* new InvalidPreparationRequest({
        message: "Choose a personal slot on a one-off chore",
      });
    }

    const [existing] = yield* sql`SELECT l.id ${liveLinks}
      WHERE p.namespace = ${namespace} AND ${slotFilter(target)}`;

    if (existing !== undefined) return yield* stale;

    const entries = yield* taskStore.preparationOccurrences({ from: now, to, timeZone }, taskId);

    const actionable = entries.some(
      ({ occurrence }) =>
        occurrence.partOfDay === partOfDay &&
        occurrence.slots.some(
          (slot) =>
            slot.memberId === memberId && (slot.status === "pending" || slot.status === "late"),
        ),
    );

    if (!actionable) return yield* stale;
  });

  const change = Effect.fn(function* (key: EventKey, request: typeof PreparationChange.Type) {
    const { calendarId, uid } = key;
    yield* lockEvent(key);

    const row = yield* readEventRow(key);
    const stale = new Conflict({ id: uid });

    if (request.eventVersion !== row.event_version || request.travelVersion !== row.travel_version)
      return yield* stale;

    const now = yield* instantNow;
    const current = scope(row, now);

    if (isUnavailable(current))
      return yield* new InvalidPreparationRequest({
        message: `Preparation is unavailable: ${current.reason}`,
      });

    const operation = request.change;
    const signature = changeKey(operation);

    if (request.version !== row.version) {
      if (
        row.version === null ||
        row.last_link_id === null ||
        request.version !== row.previous_version ||
        signature !== row.last_change
      )
        return yield* stale;

      if (isLink(operation)) {
        const [live] = yield* sql`SELECT l.id ${liveLinks}
          WHERE p.namespace = ${namespace} AND ${eventFilter(key)} AND l.id = ${row.last_link_id}
            AND l.task_version = ${operation.target.taskVersion}`;

        if (live === undefined) return yield* stale;
      }

      return { version: row.version, linkId: row.last_link_id };
    }

    const departureAt = Temporal.Instant.from(current.departure.departureInstant);
    const version = SecureRandom.uuidV4Unsafe();
    const linkId = isLink(operation) ? SecureRandom.uuidV4Unsafe() : operation.linkId;

    if (isLink(operation)) {
      if (!current.canLink) return yield* stale;

      yield* validateSlot(operation.target, current.departure, operation.timeZone);

      yield* sql`DELETE FROM ${plans} WHERE namespace = ${namespace} AND calendar_id = ${calendarId}
        AND uid = ${uid} AND (event_version <> ${request.eventVersion} OR travel_version <> ${request.travelVersion})`;
    } else {
      if (row.version === null) return yield* stale;

      const [removed] = yield* sql`DELETE FROM ${links}
        WHERE namespace = ${namespace} AND calendar_id = ${calendarId} AND uid = ${uid} AND id = ${linkId}
        RETURNING id`;

      if (removed === undefined) return yield* stale;
    }

    yield* sql`
      INSERT INTO ${plans} (namespace, calendar_id, uid, event_version, travel_version,
        departure_ms, version, previous_version, last_change, last_link_id)
      VALUES (${namespace}, ${calendarId}, ${uid}, ${request.eventVersion}, ${request.travelVersion},
        ${departureAt.epochMilliseconds}, ${version}, ${row.version}, ${signature}, ${linkId})
      ON CONFLICT (namespace, calendar_id, uid) DO UPDATE SET version = excluded.version,
        previous_version = excluded.previous_version, last_change = excluded.last_change,
        last_link_id = excluded.last_link_id
    `;

    if (isLink(operation)) {
      const { taskId, taskVersion, partOfDay, memberId, memberVersion } = operation.target;

      yield* sql`
        INSERT INTO ${links} (id, namespace, calendar_id, uid, task_id, task_version,
          part_of_day, member_id, member_version)
        VALUES (${linkId}, ${namespace}, ${calendarId}, ${uid}, ${taskId}, ${taskVersion},
          ${partOfDay ?? ""}, ${memberId}, ${memberVersion})
      `;
    }

    yield* notify;

    return { version, linkId };
  }, sql.withTransaction);

  const setCompletion = Effect.fn(function* (
    key: EventKey & { readonly linkId: string },
    request: typeof PreparationCompletion.Type,
  ) {
    const { linkId } = key;
    const { target, observed, status, operationId } = request;
    const stale = new Conflict({ id: linkId });
    yield* lockEvent(key);
    const event = yield* readEventRow(key);

    if (
      event.event_version !== request.eventVersion ||
      event.travel_version !== request.travelVersion
    )
      return yield* stale;

    const task = yield* lockTargetTask(target);

    if (
      !Predicate.isTagged(task.schedule, "Once") ||
      task.completion !== "each" ||
      !task.assignees.includes(target.memberId)
    )
      return yield* stale;

    const [slot] = yield* sql<
      CompletionRow & {
        readonly operation_id: string | null;
        readonly operation_request: string | null;
      }
    >`
      SELECT c.status, s.version AS slot_version, s.operation_id, s.operation_request
      ${checklistSlots}
      WHERE p.namespace = ${namespace} AND ${eventFilter(key)} AND l.id = ${linkId}
        AND ${slotFilter(target)} AND l.task_version = ${target.taskVersion}
        AND l.member_version = ${target.memberVersion}
    `;

    if (slot === undefined) return yield* stale;

    const current = slotState(slot);
    const signature = completionRequestKey(linkId, request);

    if (slot.operation_id === operationId) {
      if (slot.operation_request !== signature || current.status !== status) return yield* stale;

      return { linkId, ...current };
    }

    yield* requireHouseholdTimeZone(sql, request.timeZone);
    const atMs = yield* Clock.currentTimeMillis;
    const departure = scope(event, Temporal.Instant.fromEpochMilliseconds(atMs));
    const previous = status === "done" ? "pending" : "done";

    if (
      isUnavailable(departure) ||
      !departure.canLink ||
      observed.status !== previous ||
      current.status !== previous ||
      observed.slotVersion !== current.slotVersion
    )
      return yield* stale;

    const version = SecureRandom.uuidV4Unsafe();
    yield* taskStore
      .applyPreparationCompletion(task, request, { version, operationId, request: signature, atMs })
      .pipe(Effect.catchTags({ InvalidTaskRequest: () => stale, UnknownTaskMember: () => stale }));

    return { linkId, status, slotVersion: version };
  }, transact);

  return { get, choices, list, change, setCompletion, requireReviewedVersion };
});

export class DeparturePreparationStore extends Context.Service<
  DeparturePreparationStore,
  Effect.Success<typeof makeDeparturePreparation>
>()("@fridgedoor/server/DeparturePreparationStore") {
  static readonly layer = Layer.effect(this, makeDeparturePreparation);
}

/** Keeps preparation links on a task's new revision when a reorder changes only its position. */
export const PreparationLinksFollowReorders = Layer.effect(
  TaskReorderHook,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const namespace = yield* CalendarNamespace;
    const names = yield* calendarTables({ tablePrefix: namespace }).pipe(Effect.orDie);
    const links = preparationLinks(sql, names.events);

    return TaskReorderHook.of({
      positionChanged: (taskId, previousVersion, nextVersion) =>
        sql`
          UPDATE ${sql(departurePreparationLinksTable)} SET task_version = ${nextVersion}
          WHERE id IN (
            SELECT l.id ${links}
            WHERE p.namespace = ${namespace} AND l.task_id = ${taskId}
              AND l.task_version = ${previousVersion}
          )
        `.pipe(Effect.asVoid),
    });
  }),
);
