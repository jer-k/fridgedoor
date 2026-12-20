import { DateString, Event, LocalDateTime, Occurrence, endAt } from "@fridgedoor/calendar/model";
import {
  StoredCalendar,
  StoredEvent,
  isEditableSeries,
  isEligibleForLocalEditor,
  isLocalEditCalendar,
} from "@fridgedoor/domain/calendar";
import { Result, Schema } from "effect";
import {
  buildEvent,
  draftFromEvent,
  eventEditorZone,
  matchesEditableOccurrence,
  type EventDraft,
} from "./event-draft.ts";
import { type SeriesEditScope, seriesEditorZone, seriesScheduleAnchor } from "./series-edit.ts";

export const ScheduleTarget = Schema.Struct({
  resize: Schema.Boolean,
  day: Schema.String,
  clock: Schema.String,
});

type Target = typeof ScheduleTarget.Type;

export const ScheduleSelection = Schema.Struct({
  occurrence: Occurrence,
  calendar: StoredCalendar,
  zone: Schema.String,
  target: ScheduleTarget,
});

export type ScheduleSelection = typeof ScheduleSelection.Type;

const sameEvent = Schema.toEquivalence(Event);

export function canReschedule(
  calendar: typeof StoredCalendar.Type | undefined,
  occurrence: Occurrence,
) {
  return (
    calendar !== undefined &&
    isLocalEditCalendar(calendar, occurrence.event.calendarId) &&
    isEligibleForLocalEditor(occurrence.event)
  );
}

/** The range endpoint expands implicit ends and omits recurrence fields and duration. */
export function currentOneOff(
  stored: typeof StoredEvent.Type,
  occurrence: Occurrence,
  zone: string,
) {
  if (!matchesEditableOccurrence(stored, occurrence)) return false;

  const { duration: _duration, ...event } = stored.value.event;

  return sameEvent(
    { ...event, end: endAt(stored.value.event, event.start, zone) },
    occurrence.event,
  );
}

function clockOf(local: Temporal.PlainDateTime) {
  return local
    .toPlainTime()
    .toString({ smallestUnit: "second" })
    .replace(/^(\d\d:\d\d):00$/u, "$1");
}

export function scheduleTarget(occurrence: Occurrence, zone: string, resize: boolean): Target {
  if (!("startInstant" in occurrence))
    return { resize: false, day: occurrence.start.value, clock: "" };

  const local = Temporal.Instant.from(resize ? occurrence.endInstant : occurrence.startInstant)
    .toZonedDateTimeISO(zone)
    .toPlainDateTime();

  return { resize, day: local.toPlainDate().toString(), clock: clockOf(local) };
}

export function gridTarget(day: string, minutes: number, resize: boolean): Target {
  const local = Temporal.PlainDate.from(day)
    .toPlainDateTime()
    .add({ seconds: Math.round(minutes * 60) });

  return { resize, day: local.toPlainDate().toString(), clock: clockOf(local) };
}

const isDate = Schema.is(DateString);

const isTime = Schema.is(LocalDateTime);

function resolve(local: Temporal.PlainDateTime, zone: string) {
  const early = local.toZonedDateTime(zone, { disambiguation: "earlier" });
  const late = local.toZonedDateTime(zone, { disambiguation: "later" });

  return early.equals(late) ? early.toInstant() : undefined;
}

function parts(local: Temporal.PlainDateTime) {
  return { date: local.toPlainDate().toString(), time: clockOf(local) };
}

function inZone(value: Temporal.Instant, zone: string) {
  return value.toZonedDateTimeISO(zone).toPlainDateTime();
}

function timedDraft(
  initial: EventDraft,
  occurrence: Extract<Occurrence, { startInstant: string }>,
  target: Target,
  board: string,
  zone: string,
  whole: boolean,
) {
  const value =
    target.day + "T" + (target.clock.length === 5 ? target.clock + ":00" : target.clock);

  if (!isTime(value)) return Result.fail("Choose a date and time.");

  const instant = resolve(Temporal.PlainDateTime.from(value), board);

  if (!instant)
    return Result.fail("That time is skipped or repeated in " + board + ". Choose another time.");

  const before = Temporal.Instant.from(occurrence.startInstant);
  const after = Temporal.Instant.from(occurrence.endInstant);
  const start = target.resize ? before : instant;
  const end = target.resize ? instant : start.add(before.until(after));

  if (instant.equals(target.resize ? after : before))
    return Result.fail("Choose a different time or day.");

  if (Temporal.Instant.compare(end, start) <= 0)
    return Result.fail("Choose an end after the start.");

  const next = inZone(start, zone);
  let first = next;
  let last = inZone(end, zone);

  if (whole) {
    const original = inZone(before, zone);
    const drift = original.toPlainDate().until(next.toPlainDate());
    first = Temporal.PlainDate.from(initial.startDate)
      .add(drift)
      .toPlainDateTime(next.toPlainTime());

    const anchor = resolve(first, zone);

    if (!anchor)
      return Result.fail("The first event falls in a clock change. Choose another time.");

    last = inZone(anchor.add(start.until(end)), zone);
  }

  const a = parts(first);
  const b = parts(last);

  return Result.succeed({
    ...initial,
    startDate: a.date,
    startTime: a.time,
    endDate: b.date,
    endTime: b.time,
  });
}

export function proposedSchedule(
  selection: ScheduleSelection,
  stored: typeof StoredEvent.Type,
  target: Target,
  scope: SeriesEditScope,
) {
  const { occurrence, zone: board } = selection;
  const event = stored.value.event;
  const repeating = isEditableSeries(stored);

  const zone = repeating ? seriesEditorZone(event, board) : eventEditorZone(event, board);

  if (!repeating && !currentOneOff(stored, occurrence, board))
    return Result.fail("This event changed. Reopen it to review the current time.");

  if (repeating && scope !== "this" && occurrence.overridden)
    return Result.fail(
      "For an edited occurrence, choose This event or edit the series from its original schedule.",
    );

  if (!isDate(target.day)) return Result.fail("Choose a date.");

  const anchor =
    repeating && scope !== "this"
      ? seriesScheduleAnchor(stored, occurrence.recurrenceId, scope, zone)
      : undefined;

  const base = anchor?.event ?? (repeating ? occurrence.event : event);
  const initial = anchor?.draft ?? draftFromEvent(base, zone);
  let draft: EventDraft;

  if ("startInstant" in occurrence) {
    const result = timedDraft(
      initial,
      occurrence,
      target,
      board,
      zone,
      repeating && scope === "all",
    );

    if (Result.isFailure(result)) return Result.fail(result.failure);

    draft = result.success;
  } else {
    const delta = Temporal.PlainDate.from(occurrence.start.value).until(target.day);

    if (delta.days === 0) return Result.fail("Choose a different day.");

    draft = {
      ...initial,
      startDate: Temporal.PlainDate.from(initial.startDate).add(delta).toString(),
      endDate: Temporal.PlainDate.from(initial.endDate).add(delta).toString(),
    };
  }

  return Result.map(buildEvent(draft, event.uid, base, initial, zone), (value) => ({
    value,
    draft,
    zone,
  }));
}

/** The full displayed interval, with the inclusive final day for date-only spans. */
export function scheduleLabel(
  occurrence: Occurrence,
  zone: string,
  locale: string,
  target?: Target,
) {
  const date = (day: Temporal.PlainDate) => day.toLocaleString(locale, { dateStyle: "medium" });

  if (!("startInstant" in occurrence)) {
    const day = target?.day ?? occurrence.start.value;

    if (!isDate(day)) return null;

    const start = Temporal.PlainDate.from(day);
    const length = Temporal.PlainDate.from(occurrence.start.value).until(occurrence.end.value).days;
    const end = start.add({ days: length - 1 });

    return date(start) + (length > 1 ? " – " + date(end) : "") + " · All day";
  }

  const before = Temporal.Instant.from(occurrence.startInstant);
  const after = Temporal.Instant.from(occurrence.endInstant);
  let first = before;
  let last = after;

  if (target !== undefined) {
    const input =
      target.day + "T" + (target.clock.length === 5 ? target.clock + ":00" : target.clock);

    if (!isTime(input)) return null;
    const instant = resolve(Temporal.PlainDateTime.from(input), zone);

    if (!instant) return null;
    first = target.resize ? before : instant;
    last = target.resize ? instant : first.add(before.until(after));

    if (Temporal.Instant.compare(first, last) >= 0) return null;
  }

  const a = first.toZonedDateTimeISO(zone);
  const b = last.toZonedDateTimeISO(zone);
  const offset = a.offset === b.offset;
  const showTime = (time: Temporal.ZonedDateTime) =>
    clockOf(time.toPlainDateTime()) + (offset ? "" : " UTC" + time.offset);

  return (
    date(a.toPlainDate()) +
    " · " +
    showTime(a) +
    " – " +
    (a.toPlainDate().equals(b.toPlainDate()) ? "" : date(b.toPlainDate()) + " · ") +
    showTime(b)
  );
}
