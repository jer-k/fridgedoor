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
  const windowStart = midnight - dayMilliseconds;
  const windowEnd = nextMidnight + dayMilliseconds;
  const intervals: Array<{ readonly from: number; readonly to: number }> = [];

  const clip = (start: number, end: number, offset: number) => {
    const from = Math.max(start, midnight - offset);
    const to = Math.min(end, nextMidnight - offset);

    if (from >= to) return;

    const previous = intervals.at(-1);

    if (previous?.to === from) intervals[intervals.length - 1] = { from: previous.from, to };
    else intervals.push({ from, to });
  };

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
    clip(start, transition, offset);
    start = transition;
    offset = nextOffset;
  }

  clip(start, windowEnd, offset);

  return intervals;
}
