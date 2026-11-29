const dayMilliseconds = 86_400_000;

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

/** Return the first instant of a local date, or the next date's start if the date was skipped. */
export function dayStart(day: string, zone: string): number {
  const midnight = Date.parse(day);
  const before = midnight - dayMilliseconds;
  const after = midnight + dayMilliseconds;
  const wallAt = (instant: number) => Date.parse(wallTime(instant, zone));
  const candidates: number[] = [];

  for (const sample of [before, midnight, after]) {
    const candidate = midnight - (wallAt(sample) - sample);

    if (wallAt(candidate) === midnight) candidates.push(candidate);
  }

  if (candidates.length > 0) return Math.min(...candidates);

  let lower = before / 1000;
  let upper = after / 1000;

  while (upper - lower > 1) {
    const middle = Math.floor((lower + upper) / 2);

    if (wallAt(middle * 1000) < midnight) lower = middle;
    else upper = middle;
  }

  return upper * 1000;
}
