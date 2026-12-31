import type { Occurrence } from "@fridgedoor/calendar/model";
import { calendarDayRange, occurrencesOnDay } from "../calendars/day-range.ts";

export { occurrencesOnDay };

type TimedOccurrence = Extract<Occurrence, { readonly startInstant: string }>;

export function todayRange(now: string, timeZone: string) {
  const today = Temporal.Instant.from(now).toZonedDateTimeISO(timeZone).toPlainDate();

  return calendarDayRange(today, timeZone);
}

type TodayRange = ReturnType<typeof todayRange>;

interface TodaySchedule {
  readonly status: "empty" | "finished" | "remaining";
  readonly hero: TimedOccurrence | null;
  readonly remaining: ReadonlyArray<Occurrence>;
}

function compareHero(first: TimedOccurrence, second: TimedOccurrence, now: string): number {
  const firstUpcoming = first.startInstant >= now;
  const secondUpcoming = second.startInstant >= now;

  if (firstUpcoming !== secondUpcoming) return firstUpcoming ? -1 : 1;

  const startOrder = first.startInstant.localeCompare(second.startInstant);

  return (
    (firstUpcoming ? startOrder : -startOrder) ||
    first.event.calendarId.localeCompare(second.event.calendarId) ||
    first.id.localeCompare(second.id)
  );
}

export function projectToday(
  occurrences: ReadonlyArray<Occurrence>,
  now: string,
  day: TodayRange,
  showHero = true,
): TodaySchedule {
  const today = occurrencesOnDay(occurrences, day);

  const remaining = today.filter(
    (occurrence) =>
      !("startInstant" in occurrence) ||
      occurrence.startInstant >= now ||
      occurrence.endInstant > now,
  );

  let hero: TimedOccurrence | null = null;

  for (const occurrence of remaining) {
    if (
      showHero &&
      "startInstant" in occurrence &&
      (hero === null || compareHero(occurrence, hero, now) < 0)
    ) {
      hero = occurrence;
    }
  }

  const status = remaining.length > 0 ? "remaining" : today.length > 0 ? "finished" : "empty";

  return {
    status,
    hero,
    remaining:
      hero === null
        ? remaining
        : remaining.filter(
            ({ event, id }) => id !== hero.id || event.calendarId !== hero.event.calendarId,
          ),
  };
}
