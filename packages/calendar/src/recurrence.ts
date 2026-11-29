import { Result, Schema } from "effect";
import {
  DateString,
  OccurrenceLimitExceeded,
  RecurrenceError,
  isDateValue,
  isPeriod,
  isUtcValue,
  rdateStart,
} from "./model.ts";
import type {
  Event,
  Occurrence,
  OccurrencePatch,
  Override,
  RDatePeriod,
  TimeValue,
} from "./model.ts";
import { ruleStarts } from "./rrule-adapter.ts";
import {
  comparableTimedValue,
  compareStarts,
  fromInstant,
  fromWall,
  instant,
  isGapProjection,
  parseTimeInput,
  recurrenceKey,
  wall,
  zoneOf,
  zoned,
} from "./time.ts";

/** Half-open instant range. String endpoints require an offset. The optional result limit is capped at MAX_OCCURRENCES. */
export interface ExpandRange {
  readonly from: Temporal.Instant | string;
  readonly to: Temporal.Instant | string;
  readonly limit?: number;
  /** Zone in which all-day and floating times are interpreted. */
  readonly timeZone: string;
}

/** Half-open YYYY-MM-DD range measured from the start of each date in the specified read zone. */
export interface DateRange {
  readonly from: string;
  readonly to: string;
  readonly timeZone: string;
  readonly limit?: number;
}

/** Invalid recurrence or time input, or a recurrence traversal or output limit reached before expansion finished. */
export type ExpansionError = RecurrenceError | OccurrenceLimitExceeded;

/** Default and maximum number of occurrences returned by one expansion. */
export const MAX_OCCURRENCES = 10_000;

/**
 * Expand a master and its overrides into occurrences overlapping [from, to),
 * sorted by actual start. The read zone resolves all-day and floating times.
 * Recurrence errors and limit failures return no partial results.
 *
 * @example
 * import { expand } from "@fridgedoor/calendar";
 * import { event } from "@fridgedoor/calendar/testing";
 *
 * const result = expand(event({ rrule: { freq: "DAILY", count: 3 } }), [], {
 *   from: "2026-01-01T00:00:00Z",
 *   to: "2026-01-03T00:00:00Z",
 *   timeZone: "UTC",
 * });
 */
export function expand(
  event: Event,
  overrides: ReadonlyArray<Override>,
  range: ExpandRange,
): Result.Result<ReadonlyArray<Occurrence>, ExpansionError> {
  try {
    return Result.succeed(expandInRange(event, overrides, range));
  } catch (error) {
    if (error instanceof OccurrenceLimitExceeded || error instanceof RecurrenceError)
      return Result.fail(error);
    throw error;
  }
}

function dateBoundary(value: string, zone: string): Temporal.Instant {
  const date = Temporal.PlainDate.from(Schema.decodeSync(DateString)(value));

  return parseTimeInput(() => date.toZonedDateTime(zone)).toInstant();
}

/** Expand overlaps between the starts of two local dates. The exclusive end date and date or floating occurrences use the supplied zone. */
export function expandDates(
  event: Event,
  overrides: ReadonlyArray<Override>,
  range: DateRange,
): Result.Result<ReadonlyArray<Occurrence>, ExpansionError> {
  try {
    const from = dateBoundary(range.from, range.timeZone);
    const to = dateBoundary(range.to, range.timeZone);

    return expand(event, overrides, { ...range, from, to });
  } catch (error) {
    if (error instanceof RecurrenceError) return Result.fail(error);

    if (Schema.isSchemaError(error))
      return Result.fail(new RecurrenceError({ message: error.message }));
    throw error;
  }
}

function expandInRange(
  event: Event,
  overrides: ReadonlyArray<Override>,
  range: ExpandRange,
): Occurrence[] {
  const { from: start, to: end, timeZone } = range;
  const from = parseTimeInput(() => Temporal.Instant.from(start));
  const to = parseTimeInput(() => Temporal.Instant.from(end));
  const requestedLimit = range.limit ?? MAX_OCCURRENCES;
  const limit = Math.min(requestedLimit, MAX_OCCURRENCES);

  if (
    !Number.isSafeInteger(requestedLimit) ||
    limit < 1 ||
    Temporal.Instant.compare(from, to) > 0
  ) {
    throw new RecurrenceError({
      message: "Expected an ordered instant range and a positive integer limit",
    });
  }

  if (event.status === "cancelled" || from.equals(to)) return [];
  const excluded = exclusionKeys(event, timeZone);
  const byId = new Map<string, Override>();
  const originals = new Map<string, TimeValue>();
  const lower = from.subtract({ seconds: lookbackSeconds(event, timeZone) });

  const periods = new Map<string, RDatePeriod>();

  const addStart = (start: TimeValue) => {
    const key = recurrenceKey(start);

    if (!originals.has(key)) originals.set(key, start);
  };

  addStart(event.start);

  for (const start of ruleStarts(event, lower, to, timeZone)) addStart(start);

  for (const date of event.rdates ?? []) {
    const start = rdateStart(date);
    addStart(start);

    if (isPeriod(date)) periods.set(recurrenceKey(start), date);
  }

  for (const override of overrides) {
    const id = override.recurrenceId;
    const original = originals.get(recurrenceKey(id)) ?? findOriginal(event, id, timeZone) ?? id;
    const key = recurrenceKey(original);

    if (excluded.has(key)) continue;

    originals.set(key, original);
    byId.set(key, override);
  }

  const output: Occurrence[] = [];

  for (const [key, recurrenceId] of originals) {
    if (excluded.has(key)) continue;
    const override = byId.get(key);

    if (override?.cancelled || override?.patch?.status === "cancelled") continue;

    const occurrence = makeOccurrence(
      event,
      recurrenceId,
      override,
      periods.get(key),
      timeZone,
      key,
    );

    const start = instant(occurrence.start, timeZone);
    const end = instant(occurrence.end, timeZone);
    const hasDuration = !start.equals(end);

    if (
      Temporal.Instant.compare(start, to) >= 0 ||
      (hasDuration
        ? Temporal.Instant.compare(end, from) <= 0
        : Temporal.Instant.compare(start, from) < 0)
    )
      continue;

    if (output.length === limit) throw new OccurrenceLimitExceeded({ limit });
    output.push(occurrence);
  }

  return output.sort(
    (a, b) => compareStarts(a.start, b.start, timeZone) || (a.id < b.id ? -1 : Number(a.id > b.id)),
  );
}

/** Resolve EXDATEs to original slot keys, including UTC aliases for zoned starts shifted through a gap. */
export function exclusionKeys(event: Event, zone: string): ReadonlySet<string> {
  const keys = new Set<string>();

  for (const start of event.exdates ?? []) {
    const needsAlias =
      comparableTimedValue(start, event.start) &&
      isGapProjection(instant(start, zone), zoneOf(event.start, zone));

    keys.add(recurrenceKey(needsAlias ? (findOriginal(event, start, zone) ?? start) : start));
  }

  return keys;
}

/**
 * Resolve an original start before applying exclusions or overrides.
 * A UTC RECURRENCE-ID can identify a zoned slot by its shifted instant after a spring gap.
 */
export function findOriginal(
  event: Event,
  recurrenceId: TimeValue,
  zone: string,
): TimeValue | undefined {
  const key = recurrenceKey(recurrenceId);
  const matches = (start: TimeValue) => recurrenceKey(start) === key;
  const explicit = [event.start, ...(event.rdates ?? []).map(rdateStart)];

  if (matches(event.start)) return event.start;

  const at = instant(recurrenceId, zone);
  const candidates = ruleStarts(event, at, at, zone);
  const candidate = candidates.find(matches) ?? explicit.find(matches);

  if (candidate !== undefined) return candidate;

  if (
    !comparableTimedValue(recurrenceId, event.start) ||
    !isGapProjection(at, zoneOf(event.start, zone))
  )
    return undefined;

  return [...explicit, ...candidates].find(
    (start) => comparableTimedValue(recurrenceId, start) && instant(start, zone).equals(at),
  );
}

/** Merge occurrence details into a master’s event fields. A patched end or duration replaces either inherited end specification. */
export function applyPatch(event: Event, patch: OccurrencePatch): Event {
  const { end: _end, duration: _duration, ...fields } = event;

  if (patch.end !== undefined || patch.duration !== undefined) return { ...fields, ...patch };

  return { ...event, ...patch };
}

/** Check explicit starts and ends without traversing a recurrence rule. */
export function validateSeriesTimes(
  event: Event,
  overrides: ReadonlyArray<Override>,
  zone: string,
): Result.Result<void, RecurrenceError> {
  try {
    makeOccurrence(event, event.start, undefined, undefined, zone, recurrenceKey(event.start));
    const periods = new Map<string, RDatePeriod>();

    const dates = event.rdates ?? [];

    for (const date of dates) {
      if (isPeriod(date)) periods.set(recurrenceKey(date.start), date);
    }

    for (const date of dates) {
      const start = rdateStart(date);
      const key = recurrenceKey(start);
      makeOccurrence(event, start, undefined, periods.get(key), zone, key);
    }

    for (const override of overrides) {
      if (override.cancelled || override.patch?.status === "cancelled") continue;
      const key = recurrenceKey(override.recurrenceId);
      makeOccurrence(event, override.recurrenceId, override, periods.get(key), zone, key);
    }

    return Result.succeed(undefined);
  } catch (error) {
    if (error instanceof RecurrenceError) return Result.fail(error);

    if (error instanceof RangeError)
      return Result.fail(new RecurrenceError({ message: error.message }));
    throw error;
  }
}

function makeOccurrence(
  event: Event,
  recurrenceId: TimeValue,
  override: Override | undefined,
  period: RDatePeriod | undefined,
  zone: string,
  key: string,
): Occurrence {
  const patch = override?.patch;
  const requestedStart = patch?.start ?? recurrenceId;

  const start = isDateValue(requestedStart)
    ? requestedStart
    : fromInstant(requestedStart, instant(requestedStart, zone), zone);

  const end =
    patch?.end === undefined
      ? endAt(period ?? event, requestedStart, zone, patch?.duration)
      : isDateValue(patch.end)
        ? patch.end
        : fromInstant(patch.end, instant(patch.end, zone), zone);

  if (isDateValue(end) !== isDateValue(start) || compareStarts(end, start, zone) < 0) {
    throw new RecurrenceError({
      message: "The occurrence end must match the start type and be at or after it",
    });
  }

  const {
    duration: _duration,
    rrule: _rrule,
    rdates: _rdates,
    exdates: _exdates,
    ...details
  } = { ...event, ...patch };

  const occurrence = {
    id: JSON.stringify([event.uid, key]),
    uid: event.uid,
    recurrenceId,
    overridden: override !== undefined,
    event: { ...details, start, end },
  };

  if (isDateValue(start) && isDateValue(end)) return { ...occurrence, start, end };

  if (!isDateValue(start) && !isDateValue(end)) {
    return {
      ...occurrence,
      start,
      end,
      startInstant: instant(start, zone).toString({ smallestUnit: "second" }),
      endInstant: instant(end, zone).toString({ smallestUnit: "second" }),
    };
  }

  throw new RecurrenceError({ message: "The occurrence end must match the start type" });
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

/** Estimate a conservative duration in seconds for finding starts before a window whose occurrences can still overlap it. */
export function lookbackSeconds(event: Event, zone: string): number {
  if (event.end !== undefined && !isDateValue(event.start)) {
    return Math.max(
      0,
      Math.ceil(instant(event.start, zone).until(instant(event.end, zone)).total("seconds")),
    );
  }

  const inputDuration = event.duration;

  const duration =
    inputDuration === undefined
      ? isDateValue(event.start)
        ? wall(event.start).until(wall(endAt(event, event.start, zone)), { largestUnit: "day" })
        : undefined
      : parseTimeInput(() => Temporal.Duration.from(inputDuration));

  if (duration === undefined) return 0;
  const days = duration.weeks * 7 + duration.days;
  const offsetAllowance = days > 0 ? (isUtcValue(event.start) ? 0 : 48) : 0;

  return (
    ((days * 24 + duration.hours + offsetAllowance) * 60 + duration.minutes) * 60 + duration.seconds
  );
}
