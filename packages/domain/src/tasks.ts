import {
  DateString,
  DateValue,
  RRule,
  TimeValue,
  TimeZone,
  UtcValue,
  ZonedValue,
} from "@fridgedoor/calendar/model";
import { Effect, Schema, Struct } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { OccurrenceQuery } from "./calendar.ts";
import { HouseholdTimeZoneMismatch } from "./household-time-zone.ts";
import {
  AllowanceReviewRequired,
  Conflict,
  DatabaseUnavailable,
  Id,
  NotFound,
  Version,
} from "./shared.ts";

export const PartOfDay = Schema.Literals(["morning", "afternoon", "evening"]);

export type PartOfDay = typeof PartOfDay.Type;

/** Exclusive end of each part in local hours measured from the day's midnight. */
export const partOfDayEndHour = { morning: 12, afternoon: 18, evening: 24 } as const;

/** One-off schedule. Omitting the due time makes the task available anytime. */
export const OnceSchedule = Schema.TaggedStruct("Once", {
  due: Schema.optionalKey(Schema.Union([DateValue, ZonedValue, UtcValue])),
});

/** Calendar recurrence in wall time with optional excluded starts. */
export const RepeatingSchedule = Schema.TaggedStruct("Repeating", {
  start: TimeValue,
  rrule: RRule,
  exdates: Schema.optionalKey(Schema.Array(TimeValue)),
});

/**
 * Date-based schedule that advances once every slot in a cycle is done or skipped.
 * The next date is the later of the last completion's local date plus everyDays
 * and the previous due date plus one day.
 */
export const AfterCompletionSchedule = Schema.TaggedStruct("AfterCompletion", {
  start: DateString,
  everyDays: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 365 })),
});

export const TaskSchedule = Schema.Union([
  OnceSchedule,
  RepeatingSchedule,
  AfterCompletionSchedule,
]);

const title = Schema.Trimmed.check(Schema.isNonEmpty());

const description = {
  title,
  notes: Schema.optionalKey(Schema.String),
  icon: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(32))),
};

const assignment = {
  assignees: Schema.Array(Id).check(Schema.isUnique()),
  completion: Schema.Literals(["each", "any"]),
};

/** Editable task fields. Empty assignees are available to anyone. */
export const TaskDetails = Schema.Struct({
  ...description,
  ...assignment,
  schedule: TaskSchedule,
  partsOfDay: Schema.Array(PartOfDay).check(Schema.isUnique()),
  position: Schema.Int,
});

export type TaskDetails = typeof TaskDetails.Type;

/** Stored task and opaque revision token. */
export const Task = Schema.Struct({ id: Id, ...TaskDetails.fields, version: Version });

export type Task = typeof Task.Type;

/**
 * Versioned position and optional definition changes for a board drop.
 * An unchanged position with no definition changes checks the version alone.
 */
export const TaskOrderEntry = Schema.Struct({
  id: Id,
  version: Version,
  position: TaskDetails.fields.position,
  assignees: Schema.optionalKey(TaskDetails.fields.assignees),
  partsOfDay: Schema.optionalKey(TaskDetails.fields.partsOfDay),
});

/** An indivisible set of task position changes, optionally including a section move. */
export const TaskOrder = Schema.Array(TaskOrderEntry).check(
  Schema.isNonEmpty(),
  Schema.makeFilter((entries) => new Set(entries.map(({ id }) => id)).size === entries.length, {
    expected: "unique task IDs",
  }),
);

export type TaskOrder = typeof TaskOrder.Type;

export const TaskSlotStatus = Schema.Literals(["pending", "done", "skipped", "late", "missed"]);

/** Completion slot and its recorded actor and timestamp, when finished. */
export const TaskSlot = Schema.Struct({
  memberId: Schema.NullOr(Id),
  status: TaskSlotStatus,
  at: Schema.NullOr(Schema.String),
  completedBy: Schema.NullOr(Id),
});

/** A task's occurrence on a local date, with assignment and completion state. */
export const TaskOccurrence = Schema.Struct({
  id: Id,
  taskId: Id,
  occurrenceKey: Id,
  partOfDay: Schema.NullOr(PartOfDay),
  due: Schema.NullOr(TimeValue),
  dueInstant: Schema.NullOr(Schema.String),
  day: DateString,
  ...description,
  ...assignment,
  slots: Schema.Array(TaskSlot),
});

/** Expanded task occurrence with one slot per assignee or one shared slot. */
export type TaskOccurrence = typeof TaskOccurrence.Type;

const versionedTaskSlot = Schema.Struct({ ...TaskSlot.fields, slotVersion: Version });

/** Occurrence snapshot used to make conditional completion writes. */
export const VersionedTaskOccurrence = Schema.Struct({
  ...TaskOccurrence.fields,
  taskVersion: Version,
  slots: Schema.Array(versionedTaskSlot),
});

export type VersionedTaskOccurrence = typeof VersionedTaskOccurrence.Type;

/**
 * Half-open instant range and read zone, optionally filtered by up to 200 member IDs.
 * Use calendar with local midnight bounds to read scheduled slots by due date.
 */
export const TaskOccurrenceQuery = OccurrenceQuery.mapFields((fields) => ({
  ...Struct.omit(fields, ["calendars"]),
  projection: Schema.optionalKey(Schema.Literal("calendar")),
}));

/** A personal routine for one member on a calendar date in the caller's time zone. */
export const TaskRoutineQuery = Schema.Struct({
  memberId: Id,
  day: DateString,
  timeZone: TimeZone,
});

export const TaskRoutineStep = Schema.Struct({
  occurrence: TaskOccurrence.mapFields(Struct.omit(["assignees", "completion", "slots"])),
  slot: TaskSlot.mapFields((fields) => ({ ...fields, memberId: Id })),
});

export type TaskRoutineStep = typeof TaskRoutineStep.Type;

/** Ordered steps, the first two actionable steps, and the member's progress on the given day. */
export const TaskRoutine = Schema.Struct({
  ...TaskRoutineQuery.fields,
  steps: Schema.Array(TaskRoutineStep),
  current: Schema.NullOr(TaskRoutineStep),
  next: Schema.NullOr(TaskRoutineStep),
  progress: Schema.Struct({ finished: Schema.Natural, total: Schema.Natural }),
});

export type TaskRoutine = typeof TaskRoutine.Type;

/** Personal routine step with the same task and slot revisions as the task-occurrences API. */
export const VersionedTaskRoutineStep = Schema.Struct({
  occurrence: Schema.Struct({ ...TaskRoutineStep.fields.occurrence.fields, taskVersion: Version }),
  slot: versionedTaskSlot.mapFields((fields) => ({ ...fields, memberId: Id })),
});

export type VersionedTaskRoutineStep = typeof VersionedTaskRoutineStep.Type;

/** A routine snapshot with revisions on every step, including current and next. */
export const VersionedTaskRoutine = Schema.Struct({
  ...TaskRoutine.fields,
  steps: Schema.Array(VersionedTaskRoutineStep),
  current: Schema.NullOr(VersionedTaskRoutineStep),
  next: Schema.NullOr(VersionedTaskRoutineStep),
});

export type VersionedTaskRoutine = typeof VersionedTaskRoutine.Type;

/** Identity of a completion. The optional member identifies a personal slot or credits a shared completion. */
export const TaskCompletionTarget = Schema.Struct({
  taskId: Id,
  occurrenceKey: Id,
  partOfDay: Schema.NullOr(PartOfDay),
  memberId: Schema.optionalKey(Schema.NullOr(Id)),
});

export type TaskCompletionTarget = typeof TaskCompletionTarget.Type;

/** Observed task, slot, and actor revisions and the retry identity of one logical write. */
export const TaskCompletionGuard = Schema.Struct({
  taskVersion: Version,
  slotVersion: Version,
  actorVersion: Schema.NullOr(Version),
  operationId: Schema.String.check(Schema.isUUID(4)),
});

export type TaskCompletionGuard = typeof TaskCompletionGuard.Type;

export const TaskCompletion = Schema.Struct({
  ...TaskCompletionTarget.fields,
  status: Schema.Literals(["done", "skipped"]),
});

export type TaskCompletion = typeof TaskCompletion.Type;

export const TaskViewDetails = Schema.Struct({
  name: title,
  groupBy: Schema.Literals(["member", "partOfDay", "due", "none"]),
  layout: Schema.Literals(["columns", "list"]),
  filter: Schema.Struct({
    members: Schema.NullOr(Schema.Array(Id).check(Schema.isUnique())),
    includeUnassigned: Schema.Boolean,
    partsOfDay: Schema.NullOr(Schema.Array(PartOfDay).check(Schema.isUnique())),
    showCompleted: Schema.Boolean,
    showSkipped: Schema.Boolean,
  }),
  sort: Schema.Literals(["manual", "due", "title"]),
  settled: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
  range: Schema.Literals(["today", "week"]),
  position: Schema.Int,
});

export type TaskViewDetails = typeof TaskViewDetails.Type;

/** Saved task board view and opaque revision token. */
export const TaskView = Schema.Struct({ id: Id, ...TaskViewDetails.fields, version: Version });

export type TaskView = typeof TaskView.Type;

/** HTTP 400 for invalid task occurrence ranges, keys, or completion targets. */
export class InvalidTaskRequest extends Schema.TaggedError<
  InvalidTaskRequest,
  { readonly brand: unique symbol }
>()("InvalidTaskRequest", { message: Schema.String }) {}

/** HTTP 400 when a task references a member that does not exist. */
export class UnknownTaskMember extends Schema.TaggedError<
  UnknownTaskMember,
  { readonly brand: unique symbol }
>()("UnknownTaskMember", { memberId: Id }) {}

export const TaskErrors = [
  NotFound.pipe(HttpApiSchema.status(404)),
  Conflict.pipe(HttpApiSchema.status(409)),
  InvalidTaskRequest.pipe(HttpApiSchema.status(400)),
  UnknownTaskMember.pipe(HttpApiSchema.status(400)),
] as const;

const precondition = { version: Version };

const taskParams = { taskId: Id };

const viewParams = { viewId: Id };

const completionErrors = [
  ...TaskErrors,
  HouseholdTimeZoneMismatch.pipe(HttpApiSchema.status(409)),
  DatabaseUnavailable.pipe(HttpApiSchema.status(503)),
] as const;

const completionQuery = {
  timeZone: TimeZone,
  guard: Schema.optionalKey(
    Schema.fromJsonString(TaskCompletionGuard).annotate({
      description: "JSON object with observed task, slot, and actor versions and a retry ID.",
    }),
  ),
  expectedPersonalSlot: Schema.optionalKey(
    Id.annotate({
      description: "Require memberId to match this member's current personal completion slot.",
    }),
  ),
};

/** Read streaks for one member or the household in the board's time zone. */
export const TaskStreaksQuery = Schema.Struct({
  timeZone: TimeZone,
  memberId: Schema.optionalKey(Id),
});

export type TaskStreaksQuery = typeof TaskStreaksQuery.Type;

/** The lengths of one member's current and best runs of qualifying days. */
export const TaskStreak = Schema.Struct({
  memberId: Id,
  current: Schema.Natural,
  best: Schema.Natural,
  todayQualified: Schema.Boolean,
});

export type TaskStreak = typeof TaskStreak.Type;

/** Personal streaks and the local date used to calculate the current runs. */
export const TaskStreaks = Schema.Struct({
  today: DateString,
  streaks: Schema.Array(TaskStreak),
});

export type TaskStreaks = typeof TaskStreaks.Type;

export class TasksGroup extends HttpApiGroup.make("tasks").add(
  HttpApiEndpoint.get("list", "/api/tasks", { success: Schema.Array(Task) }),
  HttpApiEndpoint.get("get", "/api/tasks/:taskId", {
    params: taskParams,
    success: Task,
    error: TaskErrors,
  }),
  HttpApiEndpoint.post("create", "/api/tasks", {
    payload: Schema.Struct({ id: Id, ...TaskDetails.fields }),
    success: Task.pipe(HttpApiSchema.status(201)),
    error: TaskErrors,
  }),
  HttpApiEndpoint.put("update", "/api/tasks/:taskId", {
    params: taskParams,
    payload: Schema.Struct({ ...TaskDetails.fields, ...precondition }),
    success: Task,
    error: TaskErrors,
  }),
  HttpApiEndpoint.delete("remove", "/api/tasks/:taskId", {
    params: taskParams,
    query: precondition,
    success: HttpApiSchema.NoContent,
    error: [...TaskErrors, AllowanceReviewRequired.pipe(HttpApiSchema.status(409))],
  }),
  HttpApiEndpoint.put("reorder", "/api/task-order", {
    payload: TaskOrder,
    success: HttpApiSchema.NoContent,
    error: TaskErrors,
  }),
  HttpApiEndpoint.get("occurrences", "/api/task-occurrences", {
    query: TaskOccurrenceQuery,
    success: Schema.Array(VersionedTaskOccurrence),
    error: TaskErrors,
  }),
  HttpApiEndpoint.get("routine", "/api/task-routine", {
    query: TaskRoutineQuery,
    success: VersionedTaskRoutine,
    error: TaskErrors,
  }),
  HttpApiEndpoint.get("streaks", "/api/task-streaks", {
    query: TaskStreaksQuery,
    success: TaskStreaks,
    error: [
      NotFound.pipe(HttpApiSchema.status(404)),
      DatabaseUnavailable.pipe(HttpApiSchema.status(503)),
    ],
  }),
  HttpApiEndpoint.put("complete", "/api/task-completions", {
    query: completionQuery,
    payload: TaskCompletion,
    success: TaskCompletion,
    error: completionErrors,
  }),
  HttpApiEndpoint.delete("undo", "/api/task-completions", {
    query: {
      taskId: Id,
      occurrenceKey: Id,
      partOfDay: Schema.optionalKey(PartOfDay),
      memberId: Schema.optionalKey(Id),
      ...completionQuery,
    },
    success: HttpApiSchema.NoContent,
    error: completionErrors,
  }),
) {}

/** Saved household task board views, including the two editable presets. */
export class TaskViewsGroup extends HttpApiGroup.make("taskViews").add(
  HttpApiEndpoint.get("list", "/api/task-views", { success: Schema.Array(TaskView) }),
  HttpApiEndpoint.post("create", "/api/task-views", {
    payload: Schema.Struct({ id: Id, ...TaskViewDetails.fields }),
    success: TaskView.pipe(HttpApiSchema.status(201)),
    error: TaskErrors,
  }),
  HttpApiEndpoint.put("update", "/api/task-views/:viewId", {
    params: viewParams,
    payload: Schema.Struct({ ...TaskViewDetails.fields, ...precondition }),
    success: TaskView,
    error: TaskErrors,
  }),
  HttpApiEndpoint.delete("remove", "/api/task-views/:viewId", {
    params: viewParams,
    query: precondition,
    success: HttpApiSchema.NoContent,
    error: TaskErrors,
  }),
) {}
