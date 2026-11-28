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

export function wall(value: TimeValue): Temporal.PlainDateTime {
  const text = isUtcValue(value) ? value.value.slice(0, -1) : value.value;

  return parseTimeInput(() => Temporal.PlainDateTime.from(text));
}

export function zoned(value: TimeValue, floatingZone: string): Temporal.ZonedDateTime {
  const local = wall(value);
  const zone = zoneOf(value, floatingZone);

  return parseTimeInput(() => local.toZonedDateTime(zone, { disambiguation: "compatible" }));
}

export function instant(value: TimeValue, floatingZone: string): Temporal.Instant {
  return zoned(value, floatingZone).toInstant();
}

export function fromWall(template: TimeValue, dateTime: Temporal.PlainDateTime): TimeValue {
  const value = dateTime.toString({ smallestUnit: "second" });

  return Match.valueTags(template, {
    Date: () => DateValue.make({ value: dateTime.toPlainDate().toString() }),
    Floating: () => FloatingValue.make({ value }),
    Utc: () => UtcValue.make({ value: `${value}Z` }),
    ZonedDateTime: (time) => ZonedValue.make({ value, timeZone: time.timeZone }),
  });
}

export function fromInstant(
  template: TimeValue,
  value: Temporal.Instant,
  floatingZone: string,
): TimeValue {
  const result = fromWall(
    template,
    value.toZonedDateTimeISO(zoneOf(template, floatingZone)).toPlainDateTime(),
  );

  // A local value cannot encode the second instant in a repeated hour.
  if (!isDateValue(result) && !instant(result, floatingZone).equals(value)) {
    return UtcValue.make({ value: value.toString({ smallestUnit: "second" }) });
  }

  return result;
}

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

/** The old offset also projects gap times during the interval after a forward jump. */
export function previousGapOffset(current: Temporal.ZonedDateTime): number | undefined {
  const previous = current.add({ nanoseconds: 1 }).getTimeZoneTransition("previous");

  if (previous === null) return undefined;
  const before = previous.subtract({ nanoseconds: 1 }).offsetNanoseconds;
  const gap = previous.offsetNanoseconds - before;

  return gap > 0 && Temporal.ZonedDateTime.compare(previous.add({ nanoseconds: gap }), current) > 0
    ? before
    : undefined;
}

export function isGapProjection(at: Temporal.Instant, zone: string): boolean {
  return previousGapOffset(at.toZonedDateTimeISO(zone)) !== undefined;
}

export function comparableTimedValue(value: TimeValue, template: TimeValue): boolean {
  return (
    !isDateValue(value) &&
    !isDateValue(template) &&
    !(isZonedValue(value) && isZonedValue(template) && value.timeZone === template.timeZone)
  );
}

export function compareStarts(a: TimeValue, b: TimeValue, floatingZone: string): number {
  return Temporal.Instant.compare(instant(a, floatingZone), instant(b, floatingZone));
}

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
