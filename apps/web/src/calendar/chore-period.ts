import { calendarDateRange, calendarPeriod } from "#domain/day-range";

export function chorePeriod(date: string, dayCount: number) {
  const period = calendarPeriod(date, dayCount);
  const start = period.dateAt(period.index);
  const count = period.daysAt(period.index);

  return {
    start,
    count,
    dates: Array.from({ length: count }, (_, i) => period.dateAt(period.index, i)),
  };
}

/** The list and the active grid observe the same cached occurrence range. */
export function scheduledChoreQuery({
  date,
  dayCount,
  timeZone,
  member,
  zoneReview,
}: {
  readonly date: string;
  readonly dayCount: number;
  readonly timeZone: string;
  readonly member?: string | undefined;
  readonly zoneReview?: { readonly version: number } | undefined;
}) {
  const { start, count } = chorePeriod(date, dayCount);

  return {
    ...calendarDateRange(Temporal.PlainDate.from(start), count, timeZone).query,
    projection: "calendar" as const,
    zoneVersion: zoneReview?.version,
    ...(member !== undefined && { members: [member] }),
  };
}
