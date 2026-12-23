import { partOfDayEndHour, type TaskOccurrence } from "@fridgedoor/domain/tasks";
import { DateTime } from "effect";

const shiftedDay = (date: DateTime.Zoned, days: number) =>
  DateTime.startOf(DateTime.add(date, { days }), "day");

const inZone = (now: number, timeZone: string) => DateTime.makeZonedUnsafe(now, { timeZone });

export const midnightAfter = (now: number, timeZone: string) =>
  shiftedDay(inZone(now, timeZone), 1);

export const localDay = (now: number, timeZone: string) =>
  DateTime.formatIsoDate(inZone(now, timeZone));

export function boardRange(now: number, timeZone: string, range: "today" | "week") {
  const date = DateTime.startOf(inZone(now, timeZone), "day");
  const weekday = DateTime.toParts(date).weekDay;
  const first = range === "week" ? shiftedDay(date, -((weekday + 6) % 7)) : date;
  const count = range === "week" ? 7 : 1;

  return {
    from: DateTime.formatIso(first),
    to: DateTime.formatIso(shiftedDay(first, count)),
    timeZone,
    days: Array.from({ length: count }, (_, days) =>
      DateTime.formatIsoDate(shiftedDay(first, days)),
    ),
  };
}

/** A clock deadline belongs to the board zone. All-day and untimed chores have none. */
export const taskClock = (
  { due, dueInstant }: Pick<TaskOccurrence, "due" | "dueInstant">,
  timeZone: string,
) =>
  dueInstant !== null && due?._tag !== "Date"
    ? new Intl.DateTimeFormat(undefined, { timeStyle: "short", timeZone })
        .format(new Date(dueInstant))
        .replace(/\s+/gu, "\u00a0")
    : null;

export const dayLabel = (day: string) =>
  new Intl.DateTimeFormat(undefined, {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(day));

const startOfOccurrenceDay = (day: string, timeZone: string) =>
  DateTime.makeZonedUnsafe(`${day}T00:00:00Z`, { timeZone, adjustForTimeZone: true });

const endOfOccurrenceDay = (day: string, timeZone: string) =>
  DateTime.toEpochMillis(shiftedDay(startOfOccurrenceDay(day, timeZone), 1));

export function deadlineOf({ day, due, dueInstant, partOfDay }: TaskOccurrence, timeZone: string) {
  if (partOfDay === "evening" || (partOfDay === null && due?._tag === "Date")) {
    return endOfOccurrenceDay(day, timeZone);
  }

  if (partOfDay !== null) {
    const start = startOfOccurrenceDay(day, timeZone);

    return DateTime.toEpochMillis(DateTime.setParts(start, { hour: partOfDayEndHour[partOfDay] }));
  }

  return dueInstant === null ? Infinity : Date.parse(dueInstant);
}

export function incompleteStatus(
  occurrence: TaskOccurrence,
  repeating: boolean,
  now: number,
  timeZone: string,
) {
  if (repeating && now >= endOfOccurrenceDay(occurrence.day, timeZone)) return "missed";

  return now >= deadlineOf(occurrence, timeZone) ? "late" : "pending";
}

export function nextBoardRefresh(
  now: number,
  timeZone: string,
  occurrences: ReadonlyArray<TaskOccurrence>,
) {
  let next = DateTime.toEpochMillis(midnightAfter(now, timeZone));

  for (const occurrence of occurrences) {
    const deadline = deadlineOf(occurrence, timeZone);

    if (deadline > now && deadline < next) next = deadline;
  }

  return next;
}
