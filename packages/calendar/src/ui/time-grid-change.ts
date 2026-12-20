import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { addDays } from "../layout-dates.ts";
import { DateString } from "../model-entry.ts";

/** The event button from which an occurrence action originated. */
export const TimeGridOccurrenceTarget = Schema.Struct({
  day: DateString,
  calendarId: Schema.String,
  occurrenceId: Schema.String,
  segment: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
});

/** A proposed new wall-clock start, exclusive end, or date, interpreted by the consumer. */
export const TimeGridChange = UiSchema.TaggedEnum({
  MoveTimed: {
    day: DateString,
    minutes: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThan(1440)),
  },
  ResizeTimed: {
    day: DateString,
    minutes: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1440 })),
  },
  MoveAllDay: { day: DateString },
});

/** The original button and proposed endpoint for a completed gesture. */
export const TimeGridChangeRequest = Schema.Struct({
  source: TimeGridOccurrenceTarget,
  change: TimeGridChange,
});

/** A wall-clock endpoint measured on a displayed date's 24-hour axis. */
export const TimeGridWallPoint = Schema.Struct({ day: DateString, minutes: Schema.Finite });

/** The draggable endpoints and snapshot identity of one occurrence button. */
export const TimeGridChangeSource = Schema.Struct({
  source: TimeGridOccurrenceTarget,
  revision: Schema.String,
  move: Schema.optionalKey(TimeGridWallPoint),
  resize: Schema.optionalKey(TimeGridWallPoint),
  allDay: Schema.Boolean,
});

/** The change and the source snapshot to which it applies. */
export const TimeGridChangeDraft = Schema.Struct({
  ...TimeGridChangeRequest.fields,
  revision: Schema.String,
});

type WallPoint = typeof TimeGridWallPoint.Type;

type Change = typeof TimeGridChange.Type;

const isDay = Schema.is(DateString);

/** Translate the original date span by the number of columns crossed. A release in the pickup column is a no-op. */
export function allDayChange(start: string, pickup: string, drop: string): Change | null {
  if (pickup === drop) return null;

  const day = addDays(start, (Date.parse(drop) - Date.parse(pickup)) / 86_400_000);

  return isDay(day) ? TimeGridChange.MoveAllDay({ day }) : null;
}

/** Map an endpoint onto the drop date and snap vertical changes to a quarter hour. */
export function timedChange(
  operation: "move" | "resize",
  start: WallPoint,
  day: string,
  delta: number,
): Change | null {
  const limit = operation === "move" ? 1425 : 1440;

  const minutes =
    delta === 0
      ? start.minutes
      : Math.max(0, Math.min(limit, Math.round((start.minutes + delta) / 15) * 15));

  if (day === start.day && minutes === start.minutes) return null;

  return operation === "move"
    ? TimeGridChange.MoveTimed({ day, minutes })
    : TimeGridChange.ResizeTimed({ day, minutes });
}
