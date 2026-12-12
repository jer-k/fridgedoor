import { Data, Result, Schema, SchemaIssue } from "effect";
import type { GoogleEvent } from "./google-api.ts";
import { IcsError, parse } from "./ics.ts";
import {
  DateValue,
  Event,
  OccurrencePatch,
  Override,
  RRuleError,
  RecurrenceError,
  TimeZone,
  UtcValue,
  ZonedValue,
  isDateValue,
  isZonedValue,
} from "./model.ts";
import type { TimeValue } from "./model.ts";
import { compact } from "./rrule.ts";
import { RemoteInstance, RemoteMaster } from "./sql/model.ts";
import type { RemoteItem } from "./sql/model.ts";
import { fromInstant, instant, isGapProjection } from "./time.ts";

/** The local calendar receiving the events, and the zone for timed values without one. */
export interface GoogleMappingContext {
  readonly calendarId: string;
  readonly timeZone: string;
}

/** The effect of one Google event on the mirror: store it, remove it with its instances, or skip it as unmappable. */
export type GoogleChange = Data.TaggedEnum<{
  Upsert: { readonly item: RemoteItem };
  Remove: { readonly id: string };
  Skip: { readonly id: string };
}>;

/** Constructors and matchers for GoogleChange. */
export const GoogleChange = Data.taggedEnum<GoogleChange>();

type GoogleTime = NonNullable<GoogleEvent["start"]>;

type Writable<T> = { -readonly [K in keyof T]: T[K] };

const isTimeZone = Schema.is(TimeZone);

/** Convert a Google date or RFC 3339 date-time. Timed values keep the wall time in their own zone, then the fallback zone. */
export function googleTime(time: GoogleTime, fallbackZone: string): TimeValue {
  if (time.date !== undefined) return DateValue.make({ value: time.date });

  if (time.dateTime === undefined)
    throw new RecurrenceError({ message: "Google time has no date or dateTime" });

  const instant = Temporal.Instant.from(time.dateTime).round({
    smallestUnit: "second",
    roundingMode: "trunc",
  });

  const zone =
    time.timeZone !== undefined && isTimeZone(time.timeZone) ? time.timeZone : fallbackZone;

  if (!isTimeZone(zone)) {
    return UtcValue.make({ value: instant.toString({ smallestUnit: "second" }) });
  }

  return fromInstant(
    ZonedValue.make({ value: "2000-01-01T00:00:00", timeZone: zone }),
    instant,
    zone,
  );
}

/** Let expansion resolve projected gap instants while giving exact recurrence keys priority. */
function originalStart(time: GoogleTime, fallbackZone: string): TimeValue {
  const original = googleTime(time, fallbackZone);

  if (!isZonedValue(original)) return original;

  const at = instant(original, original.timeZone);

  if (isGapProjection(at, original.timeZone)) {
    return UtcValue.make({ value: at.toString({ smallestUnit: "second" }) });
  }

  return original;
}

const recurrenceLine = /^(?:RRULE|RDATE|EXDATE)[;:][^\r\n]*$/i;

function dtstart(start: TimeValue): string {
  if (isDateValue(start)) return `DTSTART;VALUE=DATE:${compact(start.value)}`;

  if (isZonedValue(start)) return `DTSTART;TZID=${start.timeZone}:${compact(start.value)}`;

  return `DTSTART:${compact(start.value)}`;
}

/** Parse Google's RRULE, RDATE and EXDATE lines with the ICS codec. EXRULE is ignored. */
export function googleRecurrence(lines: ReadonlyArray<string>, start: TimeValue) {
  const accepted = lines.filter((line) => !/^EXRULE[;:]/i.test(line));

  if (!accepted.every((line) => recurrenceLine.test(line))) {
    throw new IcsError({ message: "Unsupported Google recurrence line" });
  }

  const text = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//fridgedoor//Google sync//EN",
    "BEGIN:VEVENT",
    "UID:google-recurrence",
    "DTSTAMP:19700101T000000Z",
    dtstart(start),
    ...accepted,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

  const [event] = Result.getOrThrow(parse(text)).events;
  const fields: Writable<Pick<Event, "rrule" | "rdates" | "exdates">> = {};

  if (event?.rrule !== undefined) fields.rrule = event.rrule;

  if (event?.rdates !== undefined) fields.rdates = event.rdates;

  if (event?.exdates !== undefined) fields.exdates = event.exdates;

  return fields;
}

function details(event: GoogleEvent, zone: string) {
  if (event.start === undefined)
    throw new RecurrenceError({ message: "Google event has no start" });

  const fields: Writable<OccurrencePatch> & { title: string; start: TimeValue } = {
    title: event.summary ?? "",
    start: googleTime(event.start, zone),
  };

  if (event.end !== undefined) fields.end = googleTime(event.end, zone);

  if (event.description !== undefined) fields.description = event.description;

  if (event.location !== undefined) fields.location = event.location;

  if (event.status === "confirmed" || event.status === "tentative") fields.status = event.status;

  if (event.transparency === "transparent") fields.transparency = "transparent";

  return fields;
}

function mapEvent(event: GoogleEvent, context: GoogleMappingContext): GoogleChange {
  const { calendarId, timeZone } = context;
  const etag = event.etag ?? null;
  const cancelled = event.status === "cancelled";

  if (event.recurringEventId === undefined) {
    if (cancelled) return GoogleChange.Remove({ id: event.id });

    const fields = details(event, timeZone);
    const recurrence = event.recurrence ?? [];

    const master: Writable<Event> = { ...fields, uid: event.iCalUID ?? event.id, calendarId };

    if (recurrence.length > 0) Object.assign(master, googleRecurrence(recurrence, fields.start));

    return GoogleChange.Upsert({
      item: {
        id: event.id,
        seriesId: event.id,
        etag,
        entry: RemoteMaster.make({ event: Event.make(master) }),
      },
    });
  }

  if (event.originalStartTime === undefined) return GoogleChange.Skip({ id: event.id });

  const recurrenceId = originalStart(event.originalStartTime, timeZone);
  const item = { id: event.id, seriesId: event.recurringEventId, etag };

  if (cancelled) {
    return GoogleChange.Upsert({
      item: {
        ...item,
        entry: RemoteInstance.make({ override: Override.make({ recurrenceId, cancelled: true }) }),
      },
    });
  }

  const fields = details(event, timeZone);

  return GoogleChange.Upsert({
    item: {
      ...item,
      entry: RemoteInstance.make({
        override: Override.make({
          recurrenceId,
          cancelled: false,
          patch: OccurrencePatch.make(fields),
        }),
        standalone: Event.make({ ...fields, uid: event.id, calendarId }),
      }),
    },
  });
}

/**
 * Map one Google event resource onto the calendar model.
 *
 * - A master or single event uses its `iCalUID` and carries its RRULE, RDATE and EXDATE lines.
 * - An instance with `recurringEventId` becomes an override keyed by `originalStartTime`, with a standalone copy for a missing master.
 * - A cancelled instance becomes a cancelled override. A cancelled master or single event is removed.
 * - Title, description, location, confirmed or tentative status and transparency are carried. Other fields are dropped.
 */
export function mapGoogleEvent(event: GoogleEvent, context: GoogleMappingContext): GoogleChange {
  try {
    return mapEvent(event, context);
  } catch (error) {
    if (
      error instanceof RangeError ||
      error instanceof RecurrenceError ||
      error instanceof RRuleError ||
      error instanceof IcsError ||
      Schema.isSchemaError(error) ||
      (error instanceof Error && SchemaIssue.isIssue(error.cause))
    ) {
      return GoogleChange.Skip({ id: event.id });
    }

    throw error;
  }
}
