import type { Occurrence } from "@fridgedoor/calendar/model";

type TimedOccurrence = Extract<Occurrence, { readonly startInstant: string }>;

/** The same local day expressed as instant bounds for queries and date bounds for Agenda. */
export function todayRange(now: string, timeZone: string) {
  const today = Temporal.Instant.from(now).toZonedDateTimeISO(timeZone);
  const date = today.toPlainDate();
  const tomorrow = date.add({ days: 1 });

  return {
    query: {
      from: today.startOfDay().toInstant().toString(),
      to: tomorrow.toZonedDateTime(timeZone).toInstant().toString(),
      timeZone,
    },
    dates: { from: date.toString(), to: tomorrow.toString() },
  };
}

type TodayRange = ReturnType<typeof todayRange>;

interface TodaySchedule {
  readonly status: "empty" | "finished" | "remaining";
  readonly hero: TimedOccurrence | null;
  readonly remaining: ReadonlyArray<Occurrence>;
}

/** Keep occurrences that belong to the requested local day, including those that continue into it. */
export function occurrencesOnDay(occurrences: ReadonlyArray<Occurrence>, day: TodayRange) {
  return occurrences.filter((occurrence) => {
    const timed = "startInstant" in occurrence;
    const { from, to } = timed ? day.query : day.dates;
    const start = timed ? occurrence.startInstant : occurrence.start.value;
    const end = timed ? occurrence.endInstant : occurrence.end.value;

    return start < to && (start === end ? start >= from : end > from);
  });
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

/** Select the earliest upcoming timed occurrence, falling back to the latest ongoing one. */
export function projectToday(
  occurrences: ReadonlyArray<Occurrence>,
  now: string,
  day: TodayRange,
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
    if ("startInstant" in occurrence && (hero === null || compareHero(occurrence, hero, now) < 0)) {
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
