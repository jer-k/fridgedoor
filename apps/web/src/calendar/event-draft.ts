import {
  DateString,
  DateValue,
  Event,
  endAt,
  FloatingValue,
  instant,
  LocalDateTime,
  recurrenceKey,
  TimeValue,
  UtcValue,
  ZonedValue,
  type Occurrence,
  type RRule,
} from "@fridgedoor/calendar/model";
import { Id, StoredEvent } from "@fridgedoor/domain/calendar";
import { Predicate, Result, Schema } from "effect";
import { SecureRandom } from "effect/crypto";

const isDateValue = Predicate.isTagged("Date");

const appEventUidPrefix = "fridgedoor-";

const isUuidV4 = Schema.is(Schema.String.check(Schema.isUUID(4)));

export function allocateAppEventUid(): string {
  return `${appEventUidPrefix}${SecureRandom.uuidV4Unsafe()}`;
}

/** Match the editor's UID convention alongside independent source, provider and stamp checks. */
export function isAppEventUid(uid: string): boolean {
  return uid.startsWith(appEventUidPrefix) && isUuidV4(uid.slice(appEventUidPrefix.length));
}

export const RepeatFrequency = Schema.Literals(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]);

const isRepeatFrequency = Schema.is(RepeatFrequency);

/** Match the frequency-only rules whose weekday or date comes from the series start. */
export function isRepeatPresetRule(
  rule: RRule,
): rule is { readonly freq: typeof RepeatFrequency.Type } {
  return isRepeatFrequency(rule.freq) && Object.keys(rule).length === 1;
}

export const EventDraft = Schema.Struct({
  calendarId: Id,
  title: Schema.String,
  location: Schema.String,
  description: Schema.String,
  startDate: Schema.String,
  startTime: Schema.String,
  endDate: Schema.String,
  endTime: Schema.String,
  allDay: Schema.Boolean,
  repeat: Schema.NullOr(RepeatFrequency),
});

export const OpenEventEditor = Schema.Struct({
  initial: EventDraft,
  original: Schema.NullOr(StoredEvent),
  recurrenceId: Schema.optionalKey(TimeValue),
  zone: Schema.String,
  triggerId: Schema.String,
});

export type EventDraft = typeof EventDraft.Type;

/**
 * Check the event fields shared by local creation and editing. Callers check the
 * calendar source and allowed recurrence separately.
 *
 * The ICS parser supplies DTSTAMP even when absent from the input. The stored model
 * cannot distinguish these imports from API clients that also supplied a stamp.
 */
export function hasLocalEventProvenance(
  event: Pick<Event, "provider" | "dtstamp" | "extra">,
): boolean {
  return (
    event.provider === undefined &&
    event.dtstamp === undefined &&
    !event.extra?.properties?.some(([name]) => name.toLowerCase() === "recurrence-id")
  );
}

export function isEligibleForLocalEditor(event: Event): boolean {
  return (
    event.rdates === undefined &&
    event.exdates === undefined &&
    event.status !== "cancelled" &&
    hasLocalEventProvenance(event)
  );
}

export function isEditableEvent({ value: { event, overrides } }: typeof StoredEvent.Type): boolean {
  return event.rrule === undefined && overrides.length === 0 && isEligibleForLocalEditor(event);
}

export function matchesEditableOccurrence(
  stored: typeof StoredEvent.Type,
  occurrence: Occurrence,
): boolean {
  const { event } = stored.value;

  return (
    !occurrence.overridden &&
    isEditableEvent(stored) &&
    event.calendarId === occurrence.event.calendarId &&
    event.uid === occurrence.uid &&
    recurrenceKey(event.start) === recurrenceKey(occurrence.recurrenceId)
  );
}

export function eventEditorZone(event: Event | undefined, displayZone: string): string {
  return event?.start._tag === "ZonedDateTime" ? event.start.timeZone : displayZone;
}

export function newEventDraft(day: string, calendarId: string): EventDraft {
  return {
    calendarId,
    title: "",
    location: "",
    description: "",
    startDate: day,
    startTime: "09:00",
    endDate: day,
    endTime: "10:00",
    allDay: false,
    repeat: null,
  };
}

function localParts(value: Temporal.Instant, zone: string) {
  const local = value.toZonedDateTimeISO(zone);

  return [
    local.toPlainDate().toString(),
    local
      .toPlainTime()
      .toString({ smallestUnit: "second" })
      .replace(/^(\d{2}:\d{2}):00$/u, "$1"),
  ] as const;
}

/** Seed timing from the saved master, resolving implicit ends and durations through the calendar model. */
export function existingEventDraft(
  { value: { event } }: typeof StoredEvent.Type,
  zone: string,
): EventDraft {
  return draftFromEvent(event, zone);
}

export function draftFromEvent(event: Event, zone: string): EventDraft {
  const end = endAt(event, event.start, zone);

  const base = {
    ...newEventDraft(event.start.value.slice(0, 10), event.calendarId),
    title: event.title,
    location: event.location?.replace(/\r\n?|\n/gu, " ") ?? "",
    description: event.description?.replace(/\r\n?/gu, "\n") ?? "",
  };

  if (!isDateValue(event.start)) {
    const [startDate, startTime] = localParts(instant(event.start, zone), zone);
    const [endDate, endTime] = localParts(instant(end, zone), zone);

    return { ...base, startDate, startTime, endDate, endTime };
  }

  const lastDay = Temporal.PlainDate.from(end.value).subtract({ days: 1 }).toString();

  return {
    ...base,
    allDay: true,
    endDate: lastDay < base.startDate ? base.startDate : lastDay,
  };
}

const isDate = Schema.is(DateString);

const isLocalTime = Schema.is(LocalDateTime);

const isEvent = Schema.is(Event);

export function sameTiming(draft: EventDraft, initial: EventDraft) {
  return (
    draft.allDay === initial.allDay &&
    draft.startDate === initial.startDate &&
    draft.endDate === initial.endDate &&
    (draft.allDay || (draft.startTime === initial.startTime && draft.endTime === initial.endTime))
  );
}

function editedTime(
  date: string,
  time: string,
  zone: string,
  template: TimeValue | undefined,
  label: string,
): Result.Result<TimeValue, string> {
  const value = `${date}T${time.length === 5 ? `${time}:00` : time}`;

  if (!isLocalTime(value)) return Result.fail(`Enter a valid ${label} time.`);

  const local = Temporal.PlainDateTime.from(value);
  const earlier = local.toZonedDateTime(zone, { disambiguation: "earlier" });

  if (!earlier.toPlainDateTime().equals(local)) {
    return Result.fail(`The ${label} time does not exist in ${zone}. Choose another time.`);
  }

  if (!earlier.equals(local.toZonedDateTime(zone, { disambiguation: "later" }))) {
    return Result.fail(`The ${label} time occurs twice in ${zone}. Choose another time.`);
  }

  if (template?._tag === "Utc") {
    return Result.succeed(UtcValue.make({ value: earlier.toInstant().toString() }));
  }

  if (template?._tag === "Floating") return Result.succeed(FloatingValue.make({ value }));

  return Result.succeed(ZonedValue.make({ value, timeZone: zone }));
}

function editedOptionalText(value: string, initial: string, original: string | undefined) {
  if (original !== undefined && value === initial) return original;

  return value.trim() === "" ? undefined : value;
}

export function buildEvent(
  draft: EventDraft,
  uid: string,
  original: Event | undefined,
  initial: EventDraft,
  zone: string,
): Result.Result<Event, string> {
  const title =
    original !== undefined && draft.title === initial.title ? original.title : draft.title.trim();

  if (title.trim() === "") return Result.fail("Enter an event title.");

  const { location, description, ...previous } = original ?? {};
  const nextLocation = editedOptionalText(draft.location, initial.location, location);
  const nextDescription = editedOptionalText(draft.description, initial.description, description);

  const repeat =
    original === undefined && draft.repeat !== null ? { rrule: { freq: draft.repeat } } : {};

  const details = {
    ...previous,
    uid: original?.uid ?? uid,
    calendarId: original?.calendarId ?? draft.calendarId,
    title,
    ...(nextLocation !== undefined && { location: nextLocation }),
    ...(nextDescription !== undefined && { description: nextDescription }),
    ...repeat,
  };

  if (original !== undefined && sameTiming(draft, initial)) {
    return Result.succeed({ ...details, start: original.start });
  }

  if (!isDate(draft.startDate) || !isDate(draft.endDate)) {
    return Result.fail("Enter valid start and end dates.");
  }

  const { end: _end, duration: _duration, ...rescheduled } = details;

  if (draft.allDay) {
    if (draft.endDate < draft.startDate)
      return Result.fail("The last day must be on or after the start date.");

    const start = DateValue.make({ value: draft.startDate });
    const endDate = Temporal.PlainDate.from(draft.endDate).add({ days: 1 }).toString();

    if (!isDate(endDate)) return Result.fail("Choose an earlier last day.");

    return Result.succeed({ ...rescheduled, start, end: DateValue.make({ value: endDate }) });
  }

  const keptStart =
    original?.start._tag !== "Date" &&
    draft.startDate === initial.startDate &&
    draft.startTime === initial.startTime
      ? original?.start
      : undefined;

  const keptEnd =
    original?.end?._tag !== "Date" &&
    draft.endDate === initial.endDate &&
    draft.endTime === initial.endTime
      ? original?.end
      : undefined;

  const start =
    keptStart === undefined
      ? editedTime(draft.startDate, draft.startTime, zone, original?.start, "start")
      : Result.succeed(keptStart);

  if (Result.isFailure(start)) return Result.fail(start.failure);

  const end =
    keptEnd === undefined
      ? editedTime(draft.endDate, draft.endTime, zone, original?.start, "end")
      : Result.succeed(keptEnd);

  if (Result.isFailure(end)) return Result.fail(end.failure);

  const value = { ...rescheduled, start: start.success, end: end.success };

  if (!isEvent(value)) return Result.fail("Enter valid start and end times.");

  if (Temporal.Instant.compare(instant(value.end, zone), instant(value.start, zone)) <= 0) {
    return Result.fail("The end time must be after the start time.");
  }

  return Result.succeed(value);
}
