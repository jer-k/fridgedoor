import { Effect, Schema } from "effect";
import {
  OccurrenceLimitExceeded,
  RecurrenceError,
  TimeZone,
  isDateValue,
  isFloatingValue,
  isPeriod,
  isUtcValue,
  rdateStart,
} from "../model.ts";
import type { Event, Override, RDatePeriod, TimeValue } from "../model.ts";
import { MAX_OCCURRENCES, endAt, findOriginal, lookbackSeconds } from "../recurrence.ts";
import type { ExpandRange } from "../recurrence.ts";
import { countedRuleEnd } from "../rrule-adapter.ts";
import { comparableTimedValue, instant, recurrenceKey, wall, zoneOf } from "../time.ts";

const day = 86_400_000;

const maxInstant = 8_640_000_000_000_000;

function isReadZoneTime(value: TimeValue) {
  return isFloatingValue(value) || isDateValue(value);
}

function lower(value: TimeValue) {
  return instant(value, "UTC").epochMilliseconds - (isReadZoneTime(value) ? day : 0);
}

function upper(value: TimeValue) {
  return instant(value, "UTC").epochMilliseconds + (isReadZoneTime(value) ? day : 0);
}

/** Parse instant endpoints and validate ordering, read zone and positive integer limit before querying SQL bounds. */
export function validateRange(range: ExpandRange) {
  return Effect.try({
    try: () => {
      const from = Temporal.Instant.from(range.from);
      const to = Temporal.Instant.from(range.to);
      const limit = range.limit ?? MAX_OCCURRENCES;

      if (
        Temporal.Instant.compare(from, to) > 0 ||
        !Schema.is(TimeZone)(range.timeZone) ||
        !Number.isSafeInteger(limit) ||
        limit < 1
      ) {
        throw new RecurrenceError({
          message: "Expected an ordered instant range, time zone and positive limit",
        });
      }

      return { ...range, from, to, limit };
    },
    catch: (error) => {
      if (error instanceof RecurrenceError) return error;

      if (error instanceof RangeError || error instanceof TypeError) {
        return new RecurrenceError({ message: error.message });
      }

      throw error;
    },
  });
}

/**
 * Bound possible master occurrences in epoch milliseconds across read zones.
 * Rule starts begin at DTSTART on the wall axis. A plain RDATE can move the
 * master's nominal duration to another zone, so allow for changes in elapsed time.
 */
export function eventBounds(event: Event) {
  return Effect.try({
    try: () => {
      const floatingDuration =
        event.end !== undefined &&
        !isDateValue(event.start) &&
        (isFloatingValue(event.start) || isFloatingValue(event.end));

      const duration = lookbackSeconds(event, "UTC") * 1000 + (floatingDuration ? 2 * day : 0);
      let startBound = lower(event.start);
      let lastEnd = upper(event.start) + duration;

      for (const date of event.rdates ?? []) {
        const start = rdateStart(date);
        startBound = Math.min(startBound, lower(start));

        const end = isPeriod(date)
          ? upper(endAt(date, start, "UTC")) +
            (isFloatingValue(start) || isFloatingValue(date.end) ? 2 * day : 0)
          : upper(start) + duration;

        const allowance = !isPeriod(date) && event.duration?.match(/[DW]/) ? 2 * day : 0;
        lastEnd = Math.max(lastEnd, end + allowance);
      }

      const rule = event.rrule;

      if (rule === undefined) return { startBound, endBound: Math.min(maxInstant, lastEnd) };

      const neutralStart = wall(event.start).toZonedDateTime("UTC").epochMilliseconds;
      const offset = isUtcValue(event.start) ? 0 : day;
      startBound = Math.min(startBound, neutralStart - offset);

      if (rule.until === undefined && rule.count === undefined) {
        return { startBound, endBound: null };
      }

      const lastStart =
        rule.until === undefined
          ? (countedRuleEnd(event)?.epochMilliseconds ?? maxInstant) + offset
          : isDateValue(rule.until)
            ? upper(rule.until) + day + offset
            : isFloatingValue(rule.until)
              ? instant(rule.until, "UTC").epochMilliseconds + offset
              : upper(rule.until);

      return {
        startBound,
        endBound: Math.min(maxInstant, Math.max(lastEnd, lastStart + duration)),
      };
    },
    catch: (error) => {
      if (error instanceof RecurrenceError) return error;

      if (error instanceof RangeError) return new RecurrenceError({ message: error.message });
      throw error;
    },
  });
}

/** Compute an upper bound in epoch milliseconds. Each floating reference endpoint can move by up to a day from UTC. Nominal days and weeks also vary in elapsed length across zone transitions. */
function occurrenceEndBound(
  source: Pick<Event, "start" | "end" | "duration">,
  start: TimeValue,
  duration: string | undefined,
  alternateZone = false,
): number {
  const end = upper(endAt(source, start, "UTC", duration));

  if (source.end !== undefined && duration === undefined) {
    return end + (isFloatingValue(source.start) || isFloatingValue(source.end) ? 2 * day : 0);
  }

  if (isDateValue(start)) return end;

  const nominal = (duration ?? source.duration)?.match(/[DW]/);

  if (!nominal) return end;

  if (isFloatingValue(start)) return end + 2 * day;

  return end + (alternateZone ? 4 * day : 0);
}

/**
 * Bound active overrides in epoch milliseconds across read zones. Without a
 * patched start, a matching original resolves to the RECURRENCE-ID instant.
 * Aliases near a gap can depend on the read zone. A lookup that exceeds its
 * work budget still permits a write by considering the possible durations.
 */
export function overrideBounds(event: Event, entries: ReadonlyArray<Override>, timeZone: string) {
  return Effect.try({
    try: () => {
      const bounds = new Map<string, { startBound: number; endBound: number }>();
      const periods = new Map<string, RDatePeriod>();

      for (const date of event.rdates ?? []) {
        if (isPeriod(date)) periods.set(recurrenceKey(date.start), date);
      }

      for (const { recurrenceId, cancelled, patch } of entries) {
        if (cancelled || patch?.status === "cancelled") continue;

        const key = recurrenceKey(recurrenceId);
        const start = patch?.start ?? recurrenceId;
        const startBound = lower(start);

        if (patch?.end !== undefined) {
          bounds.set(key, { startBound, endBound: upper(patch.end) });
          continue;
        }

        const inheritsPeriod = patch?.duration === undefined && periods.size > 0;
        const nominal = (patch?.duration ?? event.duration)?.match(/[DW]/);
        let original = recurrenceId;
        let unresolved = false;

        if (inheritsPeriod || (patch?.start === undefined && nominal)) {
          try {
            original = findOriginal(event, recurrenceId, timeZone) ?? recurrenceId;
          } catch (error) {
            if (!(error instanceof OccurrenceLimitExceeded)) throw error;
            unresolved = true;
          }
        }

        const originalKey = recurrenceKey(original);
        const source = periods.get(key) ?? periods.get(originalKey) ?? event;
        let endBound = occurrenceEndBound(source, patch?.start ?? original, patch?.duration);

        const zoneDependentAlias =
          isFloatingValue(recurrenceId) ||
          isFloatingValue(event.start) ||
          isFloatingValue(original);

        if (zoneDependentAlias || unresolved) {
          const alternateZone =
            patch?.start === undefined &&
            (isFloatingValue(recurrenceId) !== isFloatingValue(event.start) ||
              zoneOf(recurrenceId, "UTC") !== zoneOf(event.start, "UTC"));

          endBound = Math.max(
            endBound,
            occurrenceEndBound(event, start, patch?.duration, alternateZone),
          );
        }

        if (inheritsPeriod) {
          for (const [periodKey, period] of periods) {
            if (
              periodKey === key ||
              periodKey === originalKey ||
              ((zoneDependentAlias || unresolved || isFloatingValue(period.start)) &&
                comparableTimedValue(period.start, recurrenceId) &&
                lower(period.start) <= upper(recurrenceId) &&
                upper(period.start) >= lower(recurrenceId))
            ) {
              endBound = Math.max(
                endBound,
                occurrenceEndBound(period, patch?.start ?? period.start, undefined),
              );
            }
          }
        }

        bounds.set(key, { startBound, endBound: Math.min(maxInstant, endBound) });
      }

      return bounds;
    },
    catch: (error) => {
      if (error instanceof RecurrenceError) return error;

      if (error instanceof RangeError) return new RecurrenceError({ message: error.message });
      throw error;
    },
  });
}
