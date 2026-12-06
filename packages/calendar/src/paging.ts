import { addDays } from "./layout-dates.ts";

function supportedDate(day: string): string {
  if (day.length !== 10 || day < "0001-01-01") {
    throw new RangeError("Calendar date must be between 0001-01-01 and 9999-12-31");
  }

  return day;
}

/**
 * Shift a Gregorian ISO date by whole months, clamping to the final day when necessary.
 * @throws {RangeError} If the result falls outside 0001-01-01 through 9999-12-31.
 */
export function shiftMonth(day: string, months: number): string {
  const first = new Date(`${day.slice(0, 7)}-01`);
  first.setUTCMonth(first.getUTCMonth() + months + 1);
  first.setUTCDate(0);
  first.setUTCDate(Math.min(first.getUTCDate(), Number(day.slice(8))));

  return supportedDate(first.toISOString().split("T", 1)[0] ?? "");
}

/**
 * Shift a Gregorian ISO date by whole weeks, independently of time zones and DST.
 * @throws {RangeError} If the result falls outside 0001-01-01 through 9999-12-31.
 */
export function shiftWeek(day: string, weeks: number): string {
  return supportedDate(addDays(day, weeks * 7));
}

/**
 * Map a signed page index to the Gregorian YYYY-MM month relative to the anchor's month.
 * @throws {RangeError} If the result falls outside 0001-01 through 9999-12.
 */
export function monthAtPage(anchor: string, index: number): string {
  return shiftMonth(`${anchor.slice(0, 7)}-01`, index).slice(0, 7);
}

/** Map a Gregorian YYYY-MM month back to its signed page index. Also accepts an ISO date. */
export function pageOfMonth(anchor: string, month: string): number {
  const ordinal = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7));

  return ordinal(month) - ordinal(anchor);
}

/**
 * Map a signed page index to a week start. Page zero starts on the caller's ISO anchor date.
 * @throws {RangeError} If the week start falls outside 0001-01-01 through 9999-12-31.
 */
export function weekAtPage(anchor: string, index: number): string {
  return shiftWeek(anchor, index);
}

/** Map an ISO date to the signed index of its containing seven-day page, starting at the anchor. */
export function pageOfWeek(anchor: string, day: string): number {
  const weekMilliseconds = 7 * 24 * 60 * 60 * 1000;

  return Math.floor((Date.parse(day) - Date.parse(anchor)) / weekMilliseconds);
}
