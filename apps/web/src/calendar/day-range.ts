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
  return calendarDateRange(date, 1, timeZone);
}

/** Express consecutive local dates as half-open date and instant bounds. */
export function calendarDateRange(date: Temporal.PlainDate, dayCount: number, timeZone: string) {
  const end = date.add({ days: dayCount });

  return {
    query: {
      from: date.toZonedDateTime(timeZone).toInstant().toString(),
      to: end.toZonedDateTime(timeZone).toInstant().toString(),
      timeZone,
    },
    dates: { from: date.toString(), to: end.toString() },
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

/** Partition dates into consecutive pager periods, with Monday as the first day of a full week. */
export function calendarPeriod(date: string, dayCount: number) {
  const firstDay = Temporal.PlainDate.from(firstCalendarDate);
  const lastOffset = firstDay.until(Temporal.PlainDate.from(lastCalendarDate)).days;
  const offset = firstDay.until(Temporal.PlainDate.from(date)).days;
  const index = Math.floor(offset / dayCount);
  const max = Math.floor(lastOffset / dayCount);

  const dateAt = (index: number, offset = 0) =>
    firstDay.add({ days: Math.min(index * dayCount + offset, lastOffset) }).toString();

  const daysAt = (index: number) => Math.min(dayCount, lastOffset - index * dayCount + 1);
  const dateIn = (index: number) => dateAt(index, offset % dayCount);

  return { index, max, dateAt, daysAt, dateIn };
}

/** Label a date in the display locale while keeping its Gregorian day. */
export function calendarDateLabel(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    calendar: "gregory",
    dateStyle: "full",
    timeZone: "UTC",
  }).format(Date.parse(date));
}

/** Label the first and last date shown in a time view. */
export function calendarPeriodLabel(startDay: string, count: number, locale: string) {
  if (count === 1) return calendarDateLabel(startDay, locale);

  const endDay = Temporal.PlainDate.from(startDay)
    .add({ days: count - 1 })
    .toString();

  return new Intl.DateTimeFormat(locale, {
    calendar: "gregory",
    dateStyle: "medium",
    timeZone: "UTC",
  }).formatRange(Date.parse(startDay), Date.parse(endDay));
}
