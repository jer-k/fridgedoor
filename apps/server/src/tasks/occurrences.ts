import { expand, instant, recurrenceKey } from "@fridgedoor/calendar";
import { DateString, DateValue, FloatingValue, LocalDateTime } from "@fridgedoor/calendar/model";
import type { Event, TimeValue } from "@fridgedoor/calendar/model";
import {
  InvalidTaskRequest,
  partOfDayEndHour,
  type PartOfDay,
  type Task,
  type TaskCompletion,
  type TaskCompletionTarget,
  type TaskOccurrence,
  type TaskRoutineQuery,
} from "@fridgedoor/domain/tasks";
import { Match, Predicate, Result, Schema, Struct } from "effect";

export interface CompletionRow {
  readonly occurrence_key: string;
  readonly part_of_day: PartOfDay | "";
  readonly slot: string;
  readonly completed_by: string | null;
  readonly status: TaskCompletion["status"];
  readonly at: string;
  readonly local_day: string;
  readonly cycle_finished: number;
}

export interface OccurrenceRange {
  readonly projection?: "calendar";
  readonly from: Temporal.Instant;
  readonly to: Temporal.Instant;
  readonly timeZone: string;
}

interface Candidate {
  readonly key: string;
  readonly due: TimeValue | null;
  readonly current: boolean;
}

type SlotStatus = TaskOccurrence["slots"][number]["status"];

const compare = Temporal.Instant.compare;

const earlier = (a: Temporal.Instant, b: Temporal.Instant) => compare(a, b) < 0;

const inRange = (at: Temporal.Instant, range: OccurrenceRange) =>
  !earlier(at, range.from) && earlier(at, range.to);

const dayOf = (at: Temporal.Instant, zone: string) => at.toZonedDateTimeISO(zone).toPlainDate();

const midnight = (day: Temporal.PlainDate, zone: string) => day.toZonedDateTime(zone).toInstant();

const isDate = Predicate.isTagged("Date");

const isRepeating = Predicate.isTagged("Repeating");

const requestError = (message: string) => new InvalidTaskRequest({ message });

const dateKey = Schema.is(DateString);

const wallKey = Schema.is(LocalDateTime);

const parts = (task: Task): ReadonlyArray<PartOfDay | null> =>
  task.partsOfDay.length === 0 ? [null] : task.partsOfDay;

const slotIds = (task: Task) =>
  task.completion === "each" && task.assignees.length > 0 ? task.assignees : [""];

const completionId = (key: string, part: string, slot: string) => JSON.stringify([key, part, slot]);

function series(task: Task, schedule: Extract<Task["schedule"], { _tag: "Repeating" }>): Event {
  return { uid: task.id, calendarId: task.id, title: task.title, ...schedule };
}

function repeating(
  task: Task,
  schedule: Extract<Task["schedule"], { _tag: "Repeating" }>,
  range: OccurrenceRange,
) {
  return expand(series(task, schedule), [], range).pipe(
    Result.mapError((error) =>
      requestError(
        Predicate.isTagged("OccurrenceLimitExceeded")(error)
          ? `Task recurrence exceeds its expansion limit of ${error.limit}`
          : error.message,
      ),
    ),
  );
}

export function occurrenceRange(
  from: string,
  to: string,
  timeZone: string,
): Result.Result<OccurrenceRange, InvalidTaskRequest> {
  try {
    const start = Temporal.Instant.from(from);
    const end = Temporal.Instant.from(to);

    return compare(start, end) > 0
      ? Result.fail(requestError("Expected an ordered instant range"))
      : Result.succeed({ from: start, to: end, timeZone });
  } catch (error) {
    if (error instanceof RangeError)
      return Result.fail(requestError("Expected instant bounds with an offset"));
    throw error;
  }
}

export function occurrenceDayRange(day: string, timeZone: string): OccurrenceRange {
  const date = Temporal.PlainDate.from(day);

  return {
    from: midnight(date, timeZone),
    to: midnight(date.add({ days: 1 }), timeZone),
    timeZone,
  };
}

export function completionSlot(
  task: Task,
  target: TaskCompletionTarget,
): Result.Result<string, InvalidTaskRequest> {
  if (!parts(task).includes(target.partOfDay)) {
    return Result.fail(requestError("The part of day does not belong to the task"));
  }

  const [first] = slotIds(task);

  if (first === "") return Result.succeed("");

  const { memberId } = target;

  return memberId != null && task.assignees.includes(memberId)
    ? Result.succeed(memberId)
    : Result.fail(requestError("A personal completion requires an assignee"));
}

/** Find the recorded cycle boundary, or recover it from matching legacy slots. */
export function cycleFinisher(
  task: Task,
  rows: ReadonlyArray<CompletionRow>,
): CompletionRow | undefined {
  const recorded = rows.find((row) => row.cycle_finished === 1);

  if (recorded !== undefined) return recorded;

  const index = new Map(rows.map((row) => [completionId("", row.part_of_day, row.slot), row]));
  let last: CompletionRow | undefined;

  for (const part of parts(task)) {
    for (const slot of slotIds(task)) {
      const row = index.get(completionId("", part ?? "", slot));

      if (row === undefined) return undefined;

      if (
        last === undefined ||
        earlier(Temporal.Instant.from(last.at), Temporal.Instant.from(row.at))
      )
        last = row;
    }
  }

  return last;
}

/**
 * After all slots are finished, the next cycle starts on the later of the last
 * completion's stored local date plus everyDays and the previous due date plus
 * one day. The latter keeps cycle keys moving forward after early completions.
 */
function currentCycle(
  task: Task,
  schedule: Extract<Task["schedule"], { _tag: "AfterCompletion" }>,
  rows: ReadonlyArray<CompletionRow>,
): string {
  const dates = [
    ...new Set(
      rows
        .values()
        .map((row) => row.occurrence_key)
        .filter(dateKey),
    ),
  ]
    .sort()
    .reverse();

  const latest = dates[0];

  if (latest === undefined) return schedule.start;

  const lastFinished = cycleFinisher(
    task,
    rows.filter((row) => row.occurrence_key === latest),
  );

  if (lastFinished === undefined) return latest;

  const next = Temporal.PlainDate.from(lastFinished.local_day)
    .add({ days: schedule.everyDays })
    .toString();

  return next > latest ? next : Temporal.PlainDate.from(latest).add({ days: 1 }).toString();
}

function repeatingKey(
  task: Task,
  schedule: Extract<Task["schedule"], { _tag: "Repeating" }>,
  key: string,
  timeZone: string,
) {
  const [kind, ...segments] = key.split(":");
  const value = segments.join(":");
  let at: Temporal.Instant;
  let to: Temporal.Instant;

  try {
    switch (kind) {
      case "date":
        if (!dateKey(value)) return Result.succeed(false);

        at = midnight(Temporal.PlainDate.from(value), timeZone);
        break;
      case "floating":
        if (!wallKey(value)) return Result.succeed(false);

        at = instant(FloatingValue.make({ value }), timeZone);
        break;
      case "instant":
        at = Temporal.Instant.from(value.split(":gap:")[0] ?? "");
        break;
      default:
        return Result.succeed(false);
    }

    to = at.add({ nanoseconds: 1 });
  } catch (error) {
    if (error instanceof RangeError) return Result.succeed(false);
    throw error;
  }

  return repeating(task, schedule, { from: at, to, timeZone }).pipe(
    Result.map((occurrences) =>
      occurrences.some((entry) => recurrenceKey(entry.recurrenceId) === key),
    ),
  );
}

export function validCompletionKey(
  task: Task,
  key: string,
  rows: ReadonlyArray<CompletionRow>,
  timeZone: string,
) {
  return Match.valueTags(task.schedule, {
    Once: () => Result.succeed(key === "once"),
    AfterCompletion: (schedule) => Result.succeed(key === currentCycle(task, schedule, rows)),
    Repeating: (schedule) => repeatingKey(task, schedule, key, timeZone),
  });
}

function repeatingCandidates(
  task: Task,
  schedule: Extract<Task["schedule"], { _tag: "Repeating" }>,
  range: OccurrenceRange,
) {
  const { from, to, timeZone } = range;
  const start = dayOf(from, timeZone);
  const end = dayOf(to, timeZone);

  const expansionRange =
    task.partsOfDay.length === 0
      ? range
      : {
          from: midnight(start, timeZone),
          to: to.equals(midnight(end, timeZone)) ? to : midnight(end.add({ days: 1 }), timeZone),
          timeZone,
        };

  return repeating(task, schedule, expansionRange).pipe(
    Result.map((occurrences) =>
      occurrences.map((entry) => ({
        key: recurrenceKey(entry.recurrenceId),
        due: entry.start,
        current: true,
      })),
    ),
  );
}

function partBoundary(day: Temporal.PlainDate, zone: string, hour: number) {
  return hour === 24
    ? midnight(day.add({ days: 1 }), zone)
    : day.toZonedDateTime({ timeZone: zone, plainTime: { hour } }).toInstant();
}

function unfinishedStatus(
  task: Task,
  due: TimeValue | null,
  dueAt: Temporal.Instant | null,
  day: Temporal.PlainDate,
  part: PartOfDay | null,
  now: Temporal.Instant,
  zone: string,
): SlotStatus {
  const dayEnd = midnight(day.add({ days: 1 }), zone);

  if (isRepeating(task.schedule) && !earlier(now, dayEnd)) return "missed";

  if (part !== null) {
    return earlier(now, partBoundary(day, zone, partOfDayEndHour[part])) ? "pending" : "late";
  }

  const deadline = isDate(due) ? dayEnd : dueAt;

  return deadline !== null && !earlier(now, deadline) ? "late" : "pending";
}

const partOfDayStartHour = {
  morning: 0,
  afternoon: partOfDayEndHour.morning,
  evening: partOfDayEndHour.afternoon,
};

function projectOccurrence(
  task: Task,
  candidate: Candidate,
  part: PartOfDay | null,
  index: ReadonlyMap<string, CompletionRow>,
  range: OccurrenceRange,
  now: Temporal.Instant,
  members: ReadonlyArray<string> | undefined,
): TaskOccurrence | undefined {
  const { key, due, current } = candidate;
  const { timeZone } = range;
  const ids = slotIds(task);

  let visible = members === undefined ? ids : ids.filter((id) => id === "" || members.includes(id));

  if (visible.length === 0) return undefined;

  const rows = visible.map((slot) => index.get(completionId(key, part ?? "", slot)));

  const finishedInRange = rows.find(
    (row) => row !== undefined && inRange(Temporal.Instant.from(row.at), range),
  );

  const dueAt = due === null ? null : instant(due, timeZone);

  const reference =
    dueAt ?? (finishedInRange === undefined ? now : Temporal.Instant.from(finishedInRange.at));

  const day = isDate(due) ? Temporal.PlainDate.from(due.value) : dayOf(reference, timeZone);

  const scheduled = range.projection === "calendar";

  const carry =
    scheduled &&
    !isRepeating(task.schedule) &&
    dueAt !== null &&
    !inRange(dueAt, range) &&
    inRange(now, range) &&
    Temporal.PlainDate.compare(day, dayOf(now, timeZone)) < 0;

  if (scheduled && (dueAt === null || (!carry && !inRange(dueAt, range)))) return undefined;

  if (
    !scheduled &&
    part !== null &&
    !earlier(partBoundary(day, timeZone, partOfDayStartHour[part]), range.to)
  )
    return undefined;

  if (carry) {
    const today = dayOf(now, timeZone);
    visible = visible.filter((_, i) => {
      const row = rows[i];

      return row === undefined
        ? current
        : dayOf(Temporal.Instant.from(row.at), timeZone).equals(today);
    });

    if (visible.length === 0) return undefined;
  } else if (!scheduled && isRepeating(task.schedule)) {
    if (part !== null && !earlier(range.from, partBoundary(day, timeZone, partOfDayEndHour[part])))
      return undefined;
  } else if (!scheduled) {
    const pending =
      current && rows.includes(undefined) && (dueAt === null || earlier(dueAt, range.to));

    if (!pending && finishedInRange === undefined) return undefined;
  }

  const status = unfinishedStatus(task, due, dueAt, day, part, now, timeZone);
  const { id, assignees, completion } = task;

  return {
    id: JSON.stringify([id, key, part ?? "-"]),
    taskId: id,
    occurrenceKey: key,
    partOfDay: part,
    due,
    dueInstant: dueAt?.toString() ?? null,
    day: day.toString(),
    ...Struct.pick(task, ["title", "notes", "icon"]),
    assignees,
    completion: ids[0] === "" ? "any" : completion,
    slots: visible.map((slot) => {
      const row = index.get(completionId(key, part ?? "", slot));

      return {
        memberId: slot === "" ? null : slot,
        status: row?.status ?? status,
        at: row?.at ?? null,
        completedBy: row?.completed_by ?? null,
      };
    }),
  };
}

interface OccurrencePlan {
  readonly keys: ReadonlyArray<string> | undefined;
  readonly project: (rows: ReadonlyArray<CompletionRow>) => ReadonlyArray<TaskOccurrence>;
}

export function planTaskOccurrences(
  task: Task,
  range: OccurrenceRange,
  now: Temporal.Instant,
  members?: ReadonlyArray<string>,
): Result.Result<OccurrencePlan, InvalidTaskRequest> {
  if (range.from.equals(range.to)) return Result.succeed({ keys: [], project: () => [] });

  const project = (items: ReadonlyArray<Candidate>, rows: ReadonlyArray<CompletionRow>) => {
    const index = new Map(
      rows.map((row) => [completionId(row.occurrence_key, row.part_of_day, row.slot), row]),
    );

    return items.flatMap((item) =>
      parts(task).flatMap((part) => {
        const occurrence = projectOccurrence(task, item, part, index, range, now, members);

        return occurrence === undefined ? [] : [occurrence];
      }),
    );
  };

  return Match.valueTags(task.schedule, {
    Once: (schedule) =>
      Result.succeed<OccurrencePlan>({
        keys: ["once"],
        project: (rows) =>
          project([{ key: "once", due: schedule.due ?? null, current: true }], rows),
      }),
    AfterCompletion: (schedule) =>
      Result.succeed<OccurrencePlan>({
        keys: undefined,
        project: (rows) => {
          const cycle = currentCycle(task, schedule, rows);
          const keys = new Set(rows.map((row) => row.occurrence_key).filter(dateKey));
          keys.add(cycle);

          const items = [...keys].map((key) => ({
            key,
            due: DateValue.make({ value: key }),
            current: key === cycle,
          }));

          return project(items, rows);
        },
      }),
    Repeating: (schedule) =>
      repeatingCandidates(task, schedule, range).pipe(
        Result.map((items): OccurrencePlan => ({
          keys: items.map((item) => item.key),
          project: (rows) => project(items, rows),
        })),
      ),
  });
}

const compareText = (a: string, b: string) => (a < b ? -1 : Number(a > b));

const partOrder = (part: PartOfDay | null) => (part === null ? 25 : partOfDayEndHour[part]);

function compareDueInstants(a: string | null, b: string | null) {
  if (a === null) return Number(b !== null);

  if (b === null) return -1;

  return compare(a, b);
}

interface PositionedOccurrence<Occurrence extends TaskOccurrence = TaskOccurrence> {
  readonly occurrence: Occurrence;
  readonly position: number;
}

export function compareOccurrences(a: PositionedOccurrence, b: PositionedOccurrence) {
  return (
    compareText(a.occurrence.day, b.occurrence.day) ||
    partOrder(a.occurrence.partOfDay) - partOrder(b.occurrence.partOfDay) ||
    compareDueInstants(a.occurrence.dueInstant, b.occurrence.dueInstant) ||
    a.position - b.position ||
    compareText(a.occurrence.title, b.occurrence.title) ||
    compareText(a.occurrence.id, b.occurrence.id)
  );
}

/** Projects personal slots and preserves metadata carried by the occurrences and slots. */
export function projectRoutine<
  Occurrence extends Omit<TaskOccurrence, "slots">,
  Slot extends TaskOccurrence["slots"][number],
>(
  query: typeof TaskRoutineQuery.Type,
  occurrences: ReadonlyArray<
    PositionedOccurrence<Occurrence & { readonly slots: ReadonlyArray<Slot> }>
  >,
) {
  const { day, memberId } = query;

  const entries = occurrences.flatMap(({ occurrence, position }) => {
    if (occurrence.day !== day || occurrence.completion !== "each") return [];

    const slot = occurrence.slots.find((slot) => slot.memberId === memberId);

    return slot === undefined
      ? []
      : [
          {
            position,
            step: {
              occurrence: Struct.omit(occurrence, ["assignees", "completion", "slots"]),
              slot: { ...slot, memberId },
            },
          },
        ];
  });

  entries.sort(
    (
      { step: { occurrence: a }, position: aPosition },
      { step: { occurrence: b }, position: bPosition },
    ) =>
      partOrder(a.partOfDay) - partOrder(b.partOfDay) ||
      aPosition - bPosition ||
      compareText(a.taskId, b.taskId) ||
      compareText(a.id, b.id),
  );

  const steps = entries.map(({ step }) => step);

  const [current = null, next = null] = steps.filter(
    ({ slot }) => slot.status === "pending" || slot.status === "late",
  );

  const finished = steps.filter(
    ({ slot }) => slot.status === "done" || slot.status === "skipped",
  ).length;

  return { ...query, steps, current, next, progress: { finished, total: steps.length } };
}
