import type { Result } from "effect";
import {
  editAll,
  editOccurrence,
  type EditedSeries,
  type EditError,
  type EditOptions,
} from "./edits.ts";
import { slotInstant } from "./layout-dates.ts";
import {
  DateValue,
  ZonedValue,
  type Event,
  type Occurrence,
  type Override,
  type TimeValue,
} from "./model.ts";
import { fromInstant, wall } from "./time.ts";

/**
 * Month dates and day columns retain the original kind. All-day cells and slots
 * select a kind. A `timeZone` on a date or slot is the grid's zone and defaults
 * to the move's read zone.
 */
export type CalendarDropTarget =
  | { readonly kind: "date"; readonly day: string; readonly timeZone?: string }
  | { readonly kind: "all-day"; readonly day: string }
  | {
      readonly kind: "slot";
      readonly day: string;
      readonly minutes: number;
      readonly slotMinutes: number;
      readonly timeZone?: string;
    };

/** Read zone and optional original zone for timed values that were normalized to UTC. */
export interface MoveOptions extends EditOptions {
  readonly eventTimeZone?: string;
}

/** Explicit replacement times suitable for a single-occurrence or whole-event edit. */
export interface MovedTimes {
  readonly start: TimeValue;
  readonly end: TimeValue;
}

/** Whether a calendar source permits local moves. Pass undefined for a calendar without source metadata. */
export function isMovableCalendar(source?: string | null): boolean {
  return source !== "ics" && source !== "google" && source !== "caldav";
}

/**
 * Move an expanded occurrence to an ISO date or time slot. The read zone
 * interprets floating and all-day values and is the default grid zone.
 * Date-only moves keep the start clock a timed event shows in the grid's zone,
 * so it lands on the dropped date, and preserve its elapsed duration. The
 * result keeps the event's own value kind and zone. All-day spans preserve
 * their number of dates. Conversions use 24 hours per all-day date or round
 * timed duration up to whole dates (at least one).
 *
 * Slots snap down within the selected day in the grid's zone. Fold times
 * choose the earlier instant. Slots in a gap use the first valid instant, like
 * TimeGrid. Date-only timed moves shift unrepresentable wall times forward by
 * the gap length.
 */
export function moveOccurrenceTimes(
  occurrence: Occurrence,
  target: CalendarDropTarget,
  { timeZone, eventTimeZone }: MoveOptions,
): MovedTimes {
  const day = Temporal.PlainDate.from(target.day);

  const original =
    "startInstant" in occurrence ? Temporal.Instant.from(occurrence.startInstant) : undefined;

  const days =
    original === undefined
      ? wall(occurrence.start).until(wall(occurrence.end), { largestUnit: "day" }).days
      : undefined;

  const elapsed =
    "endInstant" in occurrence
      ? Temporal.Instant.from(occurrence.startInstant).until(
          Temporal.Instant.from(occurrence.endInstant),
        )
      : Temporal.Duration.from({ hours: (days ?? 0) * 24 });

  if (target.kind === "all-day" || (target.kind === "date" && original === undefined)) {
    const allDayCount = days ?? Math.max(1, Math.ceil(elapsed.total("hours") / 24));

    return {
      start: DateValue.make({ value: day.toString() }),
      end: DateValue.make({ value: day.add({ days: allDayCount }).toString() }),
    };
  }

  const template =
    original !== undefined && eventTimeZone === undefined
      ? occurrence.start
      : ZonedValue.make({ value: `${day}T00:00:00`, timeZone: eventTimeZone ?? timeZone });

  const grid = target.timeZone ?? timeZone;

  const at =
    target.kind === "slot"
      ? Temporal.Instant.from(slotInstant(target.day, snappedMinute(target), grid))
      : day
          .toZonedDateTime({
            timeZone: grid,
            plainTime: original?.toZonedDateTimeISO(grid).toPlainTime(),
          })
          .toInstant();

  return {
    start: fromInstant(template, at, timeZone),
    end: fromInstant(template, at.add(elapsed), timeZone),
  };
}

function snappedMinute(target: Extract<CalendarDropTarget, { readonly kind: "slot" }>): number {
  const { minutes, slotMinutes } = target;

  if (!Number.isInteger(slotMinutes) || slotMinutes < 1 || slotMinutes > 1440) {
    throw new RangeError("slotMinutes must be an integer from 1 through 1440");
  }

  const last = Math.floor(1439 / slotMinutes);

  return Math.max(0, Math.min(last, Math.floor(minutes / slotMinutes))) * slotMinutes;
}

/**
 * Apply a move to the current master and overrides. A recurring or already
 * overridden occurrence is edited at its original recurrence ID. A standalone
 * event receives a regular master edit. Check calendar access before calling.
 */
export function moveOccurrence(
  event: Event,
  overrides: ReadonlyArray<Override>,
  occurrence: Occurrence,
  target: CalendarDropTarget,
  options: MoveOptions,
): Result.Result<EditedSeries, EditError> {
  const patch = moveOccurrenceTimes(occurrence, target, options);

  return event.rrule !== undefined || (event.rdates?.length ?? 0) > 0 || occurrence.overridden
    ? editOccurrence(event, overrides, occurrence.recurrenceId, patch, options)
    : editAll(event, overrides, patch, options);
}
