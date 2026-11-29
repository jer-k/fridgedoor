import { RRuleTemporal } from "rrule-temporal";
import { OccurrenceLimitExceeded, isDateValue, isUtcValue } from "./model.ts";
import type { Event, RRule, TimeValue } from "./model.ts";
import { formatRRule } from "./rrule.ts";
import { fromWall, instant, parseTimeInput, previousGapOffset, wall, zoneOf } from "./time.ts";

const workLimit = 250_000;

/**
 * Use UTC as a coordinate system for wall times. The engine never skips a wall
 * time in a real zone's gap. Temporal resolves that candidate after iteration.
 */
export function ruleStarts(
  event: Event,
  from: Temporal.Instant,
  through: Temporal.Instant,
  floatingZone: string,
): TimeValue[] {
  if (event.rrule === undefined || Temporal.Instant.compare(from, through) > 0) return [];
  const { until, ...rule } = event.rrule;
  const utcUntil = isUtcValue(until) ? until.value : undefined;

  const inclusiveEnd =
    utcUntil === undefined ? undefined : parseTimeInput(() => Temporal.Instant.from(utcUntil));

  const last =
    inclusiveEnd !== undefined && Temporal.Instant.compare(inclusiveEnd, through) < 0
      ? inclusiveEnd
      : through;

  if (Temporal.Instant.compare(from, last) > 0) return [];
  const [lower, upper] = wallBounds(from, last, zoneOf(event.start, floatingZone));
  const dtstart = wall(event.start).toZonedDateTime("UTC");
  let before = upper;

  if (until !== undefined && !isUtcValue(until)) {
    const last = wall(until).toZonedDateTime("UTC");
    const end = isDateValue(until) ? last.add({ hours: 23, minutes: 59, seconds: 59 }) : last;

    if (Temporal.ZonedDateTime.compare(end, before) < 0) before = end;
  }

  if (Temporal.ZonedDateTime.compare(lower, before) > 0) return [];

  const engine = makeEngine(rule, dtstart);

  try {
    const starts: TimeValue[] = [];

    for (const candidate of engine.between(lower, before, true)) {
      const start = fromWall(event.start, candidate.toPlainDateTime());
      const at = instant(start, floatingZone);

      if (Temporal.Instant.compare(at, from) < 0 || Temporal.Instant.compare(at, last) > 0)
        continue;

      starts.push(start);
    }

    return starts;
  } catch (error) {
    if (error instanceof Error && isWorkLimit(error)) {
      throw new OccurrenceLimitExceeded({ limit: workLimit });
    }

    throw error;
  }
}

function makeEngine(rule: RRule, dtstart: Temporal.ZonedDateTime, budget = workLimit) {
  return new RRuleTemporal({
    dtstart,
    rruleString: `RRULE:${formatRRule(rule)}`,
    temporal: Temporal,
    includeDtstart: true,
    maxIterations: budget,
    maxCandidateEvaluations: budget,
    cache: false,
  });
}

/** A bounded attempt to find a COUNT rule's last wall time on the neutral axis. */
export function countedRuleEnd(event: Event): Temporal.ZonedDateTime | undefined {
  const rule = event.rrule;

  const budget = 10_000;

  if (rule?.count === undefined || rule.count > budget) return undefined;

  try {
    return makeEngine(rule, wall(event.start).toZonedDateTime("UTC"), budget).all().at(-1);
  } catch (error) {
    if (error instanceof Error && (isWorkLimit(error) || error instanceof RangeError))
      return undefined;
    throw error;
  }
}

function isWorkLimit(error: Error): boolean {
  return /maximum (?:iterations|candidate evaluations)/i.test(error.message);
}

/**
 * Widen the neutral window for offsets that occur within the instant range.
 * Immediately after a forward transition the old offset also projects gap
 * times into the range under Temporal's compatible disambiguation.
 */
function wallBounds(
  from: Temporal.Instant,
  to: Temporal.Instant,
  zone: string,
): readonly [Temporal.ZonedDateTime, Temporal.ZonedDateTime] {
  const first = parseTimeInput(() => from.toZonedDateTimeISO(zone));
  let min = previousGapOffset(first) ?? first.offsetNanoseconds;
  let max = first.offsetNanoseconds;
  let transition = first.getTimeZoneTransition("next");

  while (transition !== null && Temporal.Instant.compare(transition.toInstant(), to) <= 0) {
    min = Math.min(min, transition.offsetNanoseconds);
    max = Math.max(max, transition.offsetNanoseconds);
    transition = transition.getTimeZoneTransition("next");
  }

  return [
    from.add({ nanoseconds: min }).toZonedDateTimeISO("UTC"),
    to.add({ nanoseconds: max }).toZonedDateTimeISO("UTC"),
  ];
}
