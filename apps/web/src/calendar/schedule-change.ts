import {
  DateString,
  DateValue,
  Event,
  FloatingValue,
  LocalDateTime,
  Occurrence,
  UtcValue,
  ZonedValue,
  endAt,
  instant,
  recurrenceKey,
  type TimeValue,
} from "@fridgedoor/calendar/model";
import {
  StoredCalendar,
  StoredEvent,
  isAppEventUid,
  isEditableSeries,
  isEligibleForLocalEditor,
  isLocalEditCalendar,
  isRepeatPresetRule,
} from "@fridgedoor/domain/calendar";
import { Match, Predicate, Result, Schema } from "effect";
import { draftFromEvent, matchesEditableOccurrence } from "./event-draft.ts";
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

const isDateValue = Predicate.isTagged("Date");

/** Why a timed event still at its own time has nothing to save. */
export const unchangedTime = "Choose a different time or day.";

/** Why an all-day event still on its own day has nothing to save. */
export const unchangedDay = "Choose a different day.";

export function canReschedule(
  calendar: typeof StoredCalendar.Type | undefined,
  occurrence: Occurrence,
) {
  if (calendar?.source === "google")
    return (
      calendar.googleWrites === true &&
      calendar.googleLinkId !== undefined &&
      calendar.value.id === occurrence.event.calendarId &&
      isEligibleForLocalEditor(occurrence.event)
    );

  return (
    calendar !== undefined &&
    isLocalEditCalendar(calendar, occurrence.event.calendarId) &&
    isEligibleForLocalEditor(occurrence.event) &&
    (!occurrence.overridden || isAppEventUid(occurrence.uid)) &&
    (occurrence.event.rrule === undefined ||
      (isAppEventUid(occurrence.uid) && isRepeatPresetRule(occurrence.event.rrule)))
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

  const start =
    "startInstant" in occurrence && !isDateValue(event.start)
      ? timedValueAt(event.start, instant(event.start, zone), zone)
      : event.start;

  return (
    start !== undefined &&
    sameEvent(
      { ...event, start, end: endAt(stored.value.event, event.start, zone) },
      occurrence.event,
    )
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

type TimedValue = Exclude<TimeValue, { _tag: "Date" }>;

type TimedOccurrence = Extract<Occurrence, { startInstant: string }>;

type Stored = typeof StoredEvent.Type;

type Proposal = { readonly value: Event; readonly slot: TimeValue };

function timedValueAt(
  template: TimedValue,
  at: Temporal.Instant,
  zone: string,
): TimedValue | undefined {
  const utcTime = at.toString({ smallestUnit: "second" });

  if (utcTime.length !== 20) return undefined;
  const utc = () => UtcValue.make({ value: utcTime });

  const local = (timeZone: string) =>
    at.toZonedDateTimeISO(timeZone).toPlainDateTime().toString({ smallestUnit: "second" });

  if (
    !Predicate.isTagged(template, "Utc") &&
    !isTime(local(Predicate.isTagged(template, "Floating") ? zone : template.timeZone))
  )
    return undefined;

  const value = Match.valueTags(template, {
    Utc: utc,
    Floating: () => FloatingValue.make({ value: local(zone) }),
    ZonedDateTime: ({ timeZone }) => ZonedValue.make({ timeZone, value: local(timeZone) }),
  });

  return instant(value, zone).equals(at) ? value : utc();
}

function targetInstant(target: Target, zone: string) {
  const value =
    target.day + "T" + (target.clock.length === 5 ? target.clock + ":00" : target.clock);

  if (!isTime(value)) return Result.fail("Choose a date and time.");

  const at = resolve(Temporal.PlainDateTime.from(value), zone);

  return at === undefined
    ? Result.fail("That time is skipped or repeated in " + zone + ". Choose another time.")
    : Result.succeed(at);
}

function timedInterval(occurrence: TimedOccurrence, target: Target, zone: string) {
  const result = targetInstant(target, zone);

  if (Result.isFailure(result)) return Result.fail(result.failure);

  const before = Temporal.Instant.from(occurrence.startInstant);
  const after = Temporal.Instant.from(occurrence.endInstant);
  const at = result.success;
  const start = target.resize ? before : at;
  const end = target.resize ? at : start.add(before.until(after));

  if (at.equals(target.resize ? after : before)) return Result.fail(unchangedTime);

  if (target.resize && Temporal.Instant.compare(end, start) <= 0)
    return Result.fail("Choose an end after the start.");

  return Result.succeed({ start, end });
}

const invalidSeriesTarget =
  "This time would not occur in the revised series. Choose This event or another time.";

/** Presets inherit their clock and calendar fields from the revised master. */
function seriesSlotMatches(start: TimeValue, candidate: TimeValue, rule: Event["rrule"]) {
  const first = Temporal.PlainDate.from(start.value.slice(0, 10));
  const selected = Temporal.PlainDate.from(candidate.value.slice(0, 10));
  const days = first.until(selected).days;

  if (days < 0 || start.value.slice(10) !== candidate.value.slice(10)) return false;

  switch (rule?.freq) {
    case "DAILY":
      return true;
    case "WEEKLY":
      return days % 7 === 0;
    case "MONTHLY":
      return first.day === selected.day;
    case "YEARLY":
      return first.month === selected.month && first.day === selected.day;
    default:
      return false;
  }
}

function hasOverrideAt(stored: Stored, start: TimeValue) {
  const key = recurrenceKey(start);

  return stored.value.overrides.some(({ recurrenceId }) => recurrenceKey(recurrenceId) === key);
}

function timedProposal(
  base: Event,
  originalEnd: TimeValue | undefined,
  occurrence: TimedOccurrence,
  target: Target,
  zone: string,
  scope: SeriesEditScope | "one-off",
): Result.Result<Proposal, string> {
  const { start, end, duration, ...details } = base;
  const whole = scope === "all";
  const series = whole || scope === "following";

  if (isDateValue(start)) return Result.fail(invalidSeriesTarget);

  const interval = timedInterval(occurrence, target, zone);

  if (Result.isFailure(interval)) return Result.fail(interval.failure);

  const { start: requestedStart, end: requestedEnd } = interval.success;

  const requestedSlot = target.resize
    ? whole
      ? occurrence.recurrenceId
      : start
    : timedValueAt(start, requestedStart, zone);

  const outside = "Choose a date within the calendar’s range.";

  if (!requestedSlot) return Result.fail(outside);

  if (isDateValue(requestedSlot)) return Result.fail(invalidSeriesTarget);
  let first = target.resize ? start : requestedSlot;

  if (series && requestedSlot._tag !== start._tag) return Result.fail(invalidSeriesTarget);

  if (whole && !target.resize) {
    const from = Temporal.PlainDate.from(occurrence.recurrenceId.value.slice(0, 10));
    const to = Temporal.PlainDate.from(requestedSlot.value.slice(0, 10));
    const drift = from.until(to);
    const date = Temporal.PlainDate.from(start.value.slice(0, 10)).add(drift).toString();
    const local = date + requestedSlot.value.slice(10, 19);

    if (!isTime(local)) return Result.fail(invalidSeriesTarget);

    const at = resolve(Temporal.PlainDateTime.from(local), seriesEditorZone(base, zone));

    if (at === undefined)
      return Result.fail("The first event falls in a clock change. Choose another time.");

    const shifted = timedValueAt(start, at, zone);

    if (!shifted) return Result.fail(outside);
    first = shifted;
  }

  const firstInstant = instant(first, zone);
  const lastInstant = firstInstant.add(requestedStart.until(requestedEnd));
  const template = originalEnd === undefined || isDateValue(originalEnd) ? start : originalEnd;
  const last = timedValueAt(template, lastInstant, zone);

  if (
    !last ||
    timedValueAt(first, lastInstant, zone) === undefined ||
    timedValueAt(requestedSlot, requestedEnd, zone) === undefined ||
    (whole && timedValueAt(template, requestedEnd, zone) === undefined)
  )
    return Result.fail(outside);

  const implicit =
    duration === undefined ? { ...details, start: first } : { ...details, start: first, duration };

  const nominalEnd = (at: Temporal.Instant) =>
    duration === undefined
      ? at
      : at.toZonedDateTimeISO(seriesEditorZone(implicit, zone)).add(duration).toInstant();

  const value =
    !target.resize &&
    scope !== "this" &&
    end === undefined &&
    nominalEnd(firstInstant).equals(lastInstant) &&
    nominalEnd(requestedStart).equals(requestedEnd)
      ? implicit
      : { ...details, start: first, end: last };

  if (
    !instant(requestedSlot, zone).equals(requestedStart) ||
    !instant(endAt(value, requestedSlot, zone), zone).equals(requestedEnd) ||
    (whole && !seriesSlotMatches(first, requestedSlot, value.rrule)) ||
    (!whole && !firstInstant.equals(requestedStart))
  ) {
    return Result.fail(invalidSeriesTarget);
  }

  return Result.succeed({ value, slot: requestedSlot });
}

function allDayProposal(
  base: Event,
  occurrence: Extract<Occurrence, { start: { _tag: "Date" } }>,
  target: Target,
  zone: string,
  whole: boolean,
): Result.Result<Proposal, string> {
  if (target.resize) return Result.fail("All-day events can only be moved here.");

  const delta = Temporal.PlainDate.from(occurrence.start.value).until(target.day);

  if (delta.days === 0) return Result.fail(unchangedDay);

  const shift = (day: string) => Temporal.PlainDate.from(day).add(delta).toString();
  const start = shift(base.start.value);
  const end = base.end === undefined ? undefined : shift(base.end.value);

  const expectedEnd = shift(occurrence.end.value);

  if (!isDate(start) || !isDate(expectedEnd) || (end !== undefined && !isDate(end)))
    return Result.fail("Choose a date within the calendar’s range.");

  const slot = DateValue.make({ value: target.day });
  const first = DateValue.make({ value: start });

  const value =
    end === undefined
      ? { ...base, start: first }
      : { ...base, start: first, end: DateValue.make({ value: end }) };

  if (
    endAt(value, slot, zone).value !== expectedEnd ||
    (whole && !seriesSlotMatches(first, slot, value.rrule)) ||
    (!whole && start !== target.day)
  ) {
    return Result.fail(invalidSeriesTarget);
  }

  return Result.succeed({ value, slot });
}

export function proposedSchedule(
  selection: ScheduleSelection,
  stored: Stored,
  target: Target,
  scope: SeriesEditScope,
) {
  const { occurrence, zone } = selection;
  const { event, overrides } = stored.value;
  const google = selection.calendar.source === "google";

  if (
    google &&
    (!canReschedule(selection.calendar, occurrence) ||
      scope !== "this" ||
      event.rdates ||
      event.exdates)
  )
    return Result.fail("Check Google Calendar access and reopen this event.");
  const repeating = google ? event.rrule !== undefined : isEditableSeries(stored);

  if (
    !repeating &&
    (event.rrule !== undefined ||
      event.rdates !== undefined ||
      event.exdates !== undefined ||
      overrides.length > 0)
  )
    return Result.fail("This repeating schedule can’t be moved or resized here.");

  if (!repeating && !currentOneOff(stored, occurrence, zone))
    return Result.fail("This event changed. Reopen it to review the current time.");

  if (repeating && scope !== "this" && occurrence.overridden)
    return Result.fail(
      "For an edited occurrence, choose This event or edit the series from its original schedule.",
    );

  if (
    repeating &&
    (event.uid !== occurrence.uid ||
      event.calendarId !== occurrence.event.calendarId ||
      (!google &&
        !occurrence.overridden &&
        !seriesSlotMatches(event.start, occurrence.recurrenceId, event.rrule)))
  )
    return Result.fail("This event changed. Reopen it to review the current time.");

  if (!isDate(target.day)) return Result.fail("Choose a date.");

  const series = repeating && scope !== "this";
  const whole = repeating && scope === "all";
  const single = repeating && scope === "this";

  const anchor =
    repeating && scope !== "this"
      ? seriesScheduleAnchor(stored, occurrence.recurrenceId, scope, zone)
      : undefined;

  const original = single
    ? overrides.find(
        (entry) => recurrenceKey(entry.recurrenceId) === recurrenceKey(occurrence.recurrenceId),
      )?.patch
    : undefined;

  const base =
    anchor?.event ??
    (single ? { ...occurrence.event, start: original?.start ?? occurrence.recurrenceId } : event);

  const result =
    "startInstant" in occurrence
      ? timedProposal(
          base,
          original?.end ?? event.end,
          occurrence,
          target,
          zone,
          repeating ? scope : "one-off",
        )
      : allDayProposal(base, occurrence, target, zone, whole);

  if (Result.isFailure(result)) return Result.fail(result.failure);

  const { value, slot } = result.success;

  if (series && hasOverrideAt(stored, slot)) return Result.fail(invalidSeriesTarget);

  if (
    series &&
    scope === "following" &&
    recurrenceKey(event.start) !== recurrenceKey(occurrence.recurrenceId) &&
    value.start.value.slice(0, 10) < occurrence.recurrenceId.value.slice(0, 10)
  )
    return Result.fail("Start on or after the original occurrence date, or choose another scope.");

  const draft = {
    ...draftFromEvent(value, zone),
    repeat: anchor?.draft.repeat ?? null,
  };

  return Result.succeed({ value, draft, zone });
}

/**
 * The full displayed interval, with the inclusive final day for date-only spans.
 * Times read as on the grid's cards, plus any seconds, and never break inside.
 */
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
    const result = targetInstant(target, zone);

    if (Result.isFailure(result)) return null;

    const at = result.success;
    first = target.resize ? before : at;
    last = target.resize ? at : first.add(before.until(after));

    if (Temporal.Instant.compare(first, last) > 0 || (target.resize && first.equals(last)))
      return null;
  }

  const a = first.toZonedDateTimeISO(zone);
  const b = last.toZonedDateTimeISO(zone);
  const offset = a.offset === b.offset;

  const showTime = (time: Temporal.ZonedDateTime) =>
    time
      .toPlainTime()
      .toLocaleString(locale, { timeStyle: time.second === 0 ? "short" : "medium" })
      .replaceAll(/\s/gu, "\u00a0") + (offset ? "" : " UTC" + time.offset);

  if (first.equals(last)) return date(a.toPlainDate()) + " · " + showTime(a);

  return (
    date(a.toPlainDate()) +
    " · " +
    showTime(a) +
    " – " +
    (a.toPlainDate().equals(b.toPlainDate()) ? "" : date(b.toPlainDate()) + " · ") +
    showTime(b)
  );
}
