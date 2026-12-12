import { DateString, type Occurrence } from "@fridgedoor/calendar/model";
import { Schema } from "effect";

/** Bounds shared with the calendar grids, leaving room for adjacent days and UTC offsets. */
export const firstCalendarDate = "0001-01-01";

export const lastCalendarDate = "9998-12-31";

/** A Gregorian date whose full local day fits the calendar range. */
export const CalendarDate = DateString.check(
  Schema.makeFilter((date) => date >= firstCalendarDate && date <= lastCalendarDate),
);

/** Express a local day as half-open instant bounds for queries and date bounds for Agenda. */
export function calendarDayRange(date: Temporal.PlainDate, timeZone: string) {
  const tomorrow = date.add({ days: 1 });

  return {
    query: {
      from: date.toZonedDateTime(timeZone).toInstant().toString(),
      to: tomorrow.toZonedDateTime(timeZone).toInstant().toString(),
      timeZone,
    },
    dates: { from: date.toString(), to: tomorrow.toString() },
  };
}

/** Keep occurrences that belong to the requested local day, including those that continue into it. */
export function occurrencesOnDay(
  occurrences: ReadonlyArray<Occurrence>,
  day: ReturnType<typeof calendarDayRange>,
) {
  return occurrences.filter((occurrence) => {
    const timed = "startInstant" in occurrence;
    const { from, to } = timed ? day.query : day.dates;
    const start = timed ? occurrence.startInstant : occurrence.start.value;
    const end = timed ? occurrence.endInstant : occurrence.end.value;

    return start < to && (start === end ? start >= from : end > from);
  });
}
