const dayMilliseconds = 86_400_000;

const offsetSampleStep = dayMilliseconds / 2;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(zone: string): Intl.DateTimeFormat {
  const cached = formatters.get(zone);

  if (cached !== undefined) return cached;

  const created = new Intl.DateTimeFormat("en-GB", {
    calendar: "iso8601",
    numberingSystem: "latn",
    timeZone: zone,
    era: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const oldest = formatters.keys().next().value;

  if (formatters.size >= 32 && oldest !== undefined) formatters.delete(oldest);
  formatters.set(zone, created);

  return created;
}

function wallTime(instant: number, zone: string): string {
  const parts = new Map(
    formatter(zone)
      .formatToParts(instant)
      .map(({ type, value }) => [type, value]),
  );

  const year = Number(parts.get("year"));
  const isoYear = parts.get("era") === "BC" ? 1 - year : year;

  const yearText =
    isoYear < 0 ? `-${String(-isoYear).padStart(6, "0")}` : String(isoYear).padStart(4, "0");

  return `${yearText}-${parts.get("month")}-${parts.get("day")}T${parts.get("hour")}:${parts.get("minute")}:${parts.get("second")}Z`;
}

/** Get the Gregorian display date for a resolved instant. */
export function localDay(instant: number, zone: string): string {
  return wallTime(instant, zone).split("T", 1)[0] ?? "";
}

/** Shift an ISO Gregorian date by a whole number of days using UTC arithmetic. */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(day) + days * dayMilliseconds).toISOString().split("T", 1)[0] ?? "";
}

function utcOffset(instant: number, zone: string): number {
  return Date.parse(wallTime(instant, zone)) - instant;
}

function offsetChange(before: number, after: number, offset: number, zone: string): number {
  let lower = before;
  let upper = after;

  while (upper - lower > 1000) {
    const middle = Math.floor((lower + upper) / 2000) * 1000;

    if (utcOffset(middle, zone) === offset) lower = middle;
    else upper = middle;
  }

  return upper;
}

/** Return wall-clock minutes for an epoch millisecond, including its fractional minute. */
export function wallMinutes(instant: number, zone: string): number {
  const local = wallTime(instant, zone);

  return (
    (Date.parse(local) - Date.parse(local.split("T", 1)[0] ?? "")) / 60_000 +
    (((instant % 1000) + 1000) % 1000) / 60_000
  );
}

interface OffsetPeriod {
  readonly from: number;
  readonly to: number;
  readonly offset: number;
}

function offsetPeriods(midnight: number, zone: string): ReadonlyArray<OffsetPeriod> {
  const windowStart = midnight - dayMilliseconds;
  const windowEnd = midnight + 2 * dayMilliseconds;
  const periods: OffsetPeriod[] = [];
  let start = windowStart;
  let offset = utcOffset(start, zone);

  for (
    let sample = windowStart + offsetSampleStep;
    sample <= windowEnd;
    sample += offsetSampleStep
  ) {
    const nextOffset = utcOffset(sample, zone);

    if (nextOffset === offset) continue;

    const transition = offsetChange(sample - offsetSampleStep, sample, offset, zone);
    periods.push({ from: start, to: transition, offset });
    start = transition;
    offset = nextOffset;
  }

  periods.push({ from: start, to: windowEnd, offset });

  return periods;
}

/** Build a resolver from wall-clock minutes on a local date to the earlier fold instant or the first valid instant after a gap. */
export function slotResolver(day: string, zone: string): (minutes: number) => number {
  const midnight = Date.parse(day);
  const periods = offsetPeriods(midnight, zone);

  return (minutes) => {
    const wall = midnight + minutes * 60_000;
    let next: OffsetPeriod | undefined;

    for (const period of periods) {
      const instant = wall - period.offset;

      if (instant >= period.from && instant < period.to) return instant;

      const firstWall = period.from + period.offset;

      if (firstWall > wall && (next === undefined || firstWall < next.from + next.offset)) {
        next = period;
      }
    }

    return next?.from ?? wall;
  };
}

/** Resolve a wall-clock slot to the earlier fold instant or the first valid instant after a gap. */
export function slotInstant(day: string, minutes: number, zone: string): string {
  return new Date(slotResolver(day, zone)(minutes)).toISOString();
}

/**
 * Return the disjoint half-open instant intervals that map to a local date.
 * Sample offsets every twelve hours and find each IANA transition to the second.
 */
export function dayIntervals(
  day: string,
  zone: string,
): ReadonlyArray<{ readonly from: number; readonly to: number }> {
  const midnight = Date.parse(day);
  const nextMidnight = midnight + dayMilliseconds;
  const intervals: Array<{ readonly from: number; readonly to: number }> = [];

  for (const period of offsetPeriods(midnight, zone)) {
    const from = Math.max(period.from, midnight - period.offset);
    const to = Math.min(period.to, nextMidnight - period.offset);

    if (from >= to) continue;

    const previous = intervals.at(-1);

    if (previous?.to === from) intervals[intervals.length - 1] = { from: previous.from, to };
    else intervals.push({ from, to });
  }

  return intervals;
}
