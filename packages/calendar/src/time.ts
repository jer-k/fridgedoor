import { Match } from "effect";
import {
  DateValue,
  FloatingValue,
  RecurrenceError,
  UtcValue,
  ZonedValue,
  isDateValue,
  isUtcValue,
  isZonedValue,
} from "./model.ts";
import type { TimeValue } from "./model.ts";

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

/** Return the previous offset in nanoseconds when it still projects nonexistent wall times onto the instant after a forward jump. */
export function previousGapOffset(current: Temporal.ZonedDateTime): number | undefined {
  const previous = current.add({ nanoseconds: 1 }).getTimeZoneTransition("previous");

  if (previous === null) return undefined;
  const before = previous.subtract({ nanoseconds: 1 }).offsetNanoseconds;
  const gap = previous.offsetNanoseconds - before;

  return gap > 0 && Temporal.ZonedDateTime.compare(previous.add({ nanoseconds: gap }), current) > 0
    ? before
    : undefined;
}

/** Check whether a forward transition could project a nonexistent wall time onto this instant. */
export function isGapProjection(at: Temporal.Instant, zone: string): boolean {
  return previousGapOffset(at.toZonedDateTimeISO(zone)) !== undefined;
}

/** Check whether instant comparison can identify an alias between different timed representations or zones. */
export function comparableTimedValue(value: TimeValue, template: TimeValue): boolean {
  return (
    !isDateValue(value) &&
    !isDateValue(template) &&
    !(isZonedValue(value) && isZonedValue(template) && value.timeZone === template.timeZone)
  );
}

/** Order two calendar starts by their resolved instants in the supplied read zone. */
export function compareStarts(a: TimeValue, b: TimeValue, floatingZone: string): number {
  return Temporal.Instant.compare(instant(a, floatingZone), instant(b, floatingZone));
}

/** Carry the original wall-time distance to a replacement anchor, using the replacement’s time representation. */
export function translatedStart(
  value: TimeValue,
  original: TimeValue,
  replacement: TimeValue,
  floatingZone: string,
): TimeValue {
  const sameZone = zoneOf(value, floatingZone) === zoneOf(original, floatingZone);

  const originalWall = sameZone
    ? wall(value)
    : instant(value, floatingZone)
        .toZonedDateTimeISO(zoneOf(original, floatingZone))
        .toPlainDateTime();

  return fromWall(
    replacement,
    wall(replacement).add(wall(original).until(originalWall, { largestUnit: "day" })),
  );
}
