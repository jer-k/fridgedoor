import { isDateValue, isZonedValue, type TimeValue } from "./model.ts";
import { fromWall, instant, wall, zoneOf } from "./time-values.ts";

export {
  fromInstant,
  fromWall,
  instant,
  parseTimeInput,
  recurrenceKey,
  wall,
  zoneOf,
  zoned,
} from "./time-values.ts";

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
