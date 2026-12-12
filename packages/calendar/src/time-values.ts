import { Match } from "effect";
import {
  DateValue,
  FloatingValue,
  RecurrenceError,
  UtcValue,
  ZonedValue,
  isDateValue,
  isUtcValue,
} from "./model.ts";
import type { Event, TimeValue } from "./model.ts";

/** Resolve the zone used for time arithmetic. All-day and floating values take the caller’s read zone. */
export function zoneOf(value: TimeValue, floatingZone: string): string {
  return Match.valueTags(value, {
    ZonedDateTime: (time) => time.timeZone,
    Utc: () => "UTC",
    Date: () => floatingZone,
    Floating: () => floatingZone,
  });
}

/** Convert range errors at the point where Temporal interprets input. */
export function parseTimeInput<A>(parse: () => A): A {
  try {
    return parse();
  } catch (error) {
    if (error instanceof RangeError) throw new RecurrenceError({ message: error.message });
    throw error;
  }
}

/** Read the calendar and clock fields without resolving a zone or offset. */
export function wall(value: TimeValue): Temporal.PlainDateTime {
  const text = isUtcValue(value) ? value.value.slice(0, -1) : value.value;

  return parseTimeInput(() => Temporal.PlainDateTime.from(text));
}

/** Resolve a wall time using the earlier instant in a fold and the later wall time in a gap. */
export function zoned(value: TimeValue, floatingZone: string): Temporal.ZonedDateTime {
  const local = wall(value);
  const zone = zoneOf(value, floatingZone);

  return parseTimeInput(() => local.toZonedDateTime(zone, { disambiguation: "compatible" }));
}

/** Resolve the time to an instant, using the supplied read zone for dates and floating times. */
export function instant(value: TimeValue, floatingZone: string): Temporal.Instant {
  return zoned(value, floatingZone).toInstant();
}

/** Build a second-precision value with the template’s variant and named zone. */
export function fromWall(template: TimeValue, dateTime: Temporal.PlainDateTime): TimeValue {
  const value = dateTime.toString({ smallestUnit: "second" });

  return Match.valueTags(template, {
    Date: () => DateValue.make({ value: dateTime.toPlainDate().toString() }),
    Floating: () => FloatingValue.make({ value }),
    Utc: () => UtcValue.make({ value: `${value}Z` }),
    ZonedDateTime: (time) => ZonedValue.make({ value, timeZone: time.timeZone }),
  });
}

/** Preserve the instant in UTC when a local value would round-trip to the earlier instant in a repeated hour. */
export function fromInstant(
  template: TimeValue,
  value: Temporal.Instant,
  floatingZone: string,
): TimeValue {
  const result = fromWall(
    template,
    value.toZonedDateTimeISO(zoneOf(template, floatingZone)).toPlainDateTime(),
  );

  if (!isDateValue(result) && !instant(result, floatingZone).equals(value)) {
    return UtcValue.make({ value: value.toString({ smallestUnit: "second" }) });
  }

  return result;
}

/** Compute the end at a new start. Explicit timed ends carry elapsed duration forward, while nominal days and weeks follow the local calendar. */
export function endAt(
  event: Pick<Event, "start" | "end" | "duration">,
  start: TimeValue,
  zone: string,
  durationOverride?: string,
): TimeValue {
  const duration = durationOverride ?? event.duration;

  if (event.end !== undefined && durationOverride === undefined) {
    if (isDateValue(event.start) && isDateValue(event.end)) {
      const days = wall(event.start).toPlainDate().until(wall(event.end).toPlainDate()).days;

      return fromWall(start, wall(start).add({ days }));
    }

    const elapsed = instant(event.start, zone).until(instant(event.end, zone));

    return fromInstant(start, instant(start, zone).add(elapsed), zone);
  }

  if (isDateValue(start)) {
    const days =
      duration === undefined ? { days: 1 } : parseTimeInput(() => Temporal.Duration.from(duration));

    if (duration?.includes("T"))
      throw new RecurrenceError({ message: "All-day durations must use whole days" });

    return fromWall(start, wall(start).add(days));
  }

  if (duration === undefined) return start;

  return fromInstant(
    start,
    zoned(start, zone)
      .add(parseTimeInput(() => Temporal.Duration.from(duration)))
      .toInstant(),
    zone,
  );
}

/** Derive the original-slot key. Zoned times normally share the equivalent UTC key, with a wall-time suffix distinguishing spring gaps. */
export function recurrenceKey(value: TimeValue): string {
  return Match.valueTags(value, {
    Date: (time) => `date:${time.value}`,
    Floating: (time) => `floating:${time.value}`,
    Utc: (time) => `instant:${time.value}`,
    ZonedDateTime: (time) => {
      const local = wall(time);
      const { timeZone } = time;

      const resolved = parseTimeInput(() =>
        local.toZonedDateTime(timeZone, { disambiguation: "compatible" }),
      );

      const key = `instant:${resolved.toInstant().toString()}`;

      return local.equals(resolved.toPlainDateTime()) ? key : `${key}:gap:${time.value}`;
    },
  });
}
