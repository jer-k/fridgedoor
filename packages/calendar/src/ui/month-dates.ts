import { Schema } from "effect";
import { addDays } from "../layout-dates.ts";

/** First Gregorian day available for display and navigation. */
export const firstDisplayDay = "0001-01-01";

/** Last Gregorian day available for display and navigation. */
export const lastDisplayDay = "9998-12-31";

const firstDisplayMonth = firstDisplayDay.slice(0, 7);

const lastDisplayMonth = lastDisplayDay.slice(0, 7);

/** Gregorian YYYY-MM display month with room for four-digit padding dates. */
export const DisplayMonth = Schema.String.check(
  Schema.isPattern(/^\d{4}-(?:0[1-9]|1[0-2])$/),
  Schema.makeFilter((month) => month >= firstDisplayMonth && month <= lastDisplayMonth, {
    expected: `a display month from ${firstDisplayMonth} through ${lastDisplayMonth}`,
  }),
);

/** Clamp a Gregorian date to the supported range. */
export function clampDisplayDay(day: string): string {
  if (day < firstDisplayDay) return firstDisplayDay;

  return day > lastDisplayDay ? lastDisplayDay : day;
}

/** Sunday is zero, Saturday is six. */
export const WeekdayIndex = Schema.Literals([0, 1, 2, 3, 4, 5, 6]);

interface WeekLocale extends Intl.Locale {
  getWeekInfo?(): { readonly weekend: ReadonlyArray<number> };
  readonly weekInfo?: { readonly weekend: ReadonlyArray<number> };
}

/** Resolve the local weekend, with Saturday and Sunday as the fallback. */
export function weekendOf(locale: string): ReadonlySet<number> {
  const display: WeekLocale = new Intl.Locale(locale);
  const info = display.getWeekInfo?.() ?? display.weekInfo;

  return new Set(info?.weekend.map((day) => day % 7) ?? [0, 6]);
}

/** Shift a Gregorian date by months, clamping to the final day when necessary. */
export function shiftMonth(day: string, months: number): string {
  const first = new Date(`${day.slice(0, 7)}-01`);
  first.setUTCMonth(first.getUTCMonth() + months + 1);
  first.setUTCDate(0);
  first.setUTCDate(Math.min(first.getUTCDate(), Number(day.slice(8))));

  return first.toISOString().split("T", 1)[0] ?? "";
}

/** Get the ISO week number containing a Gregorian date. */
export function isoWeek(day: string): number {
  const weekday = new Date(day).getUTCDay() || 7;
  const thursday = addDays(day, 4 - weekday);
  const january = `${thursday.slice(0, 4)}-01-01`;

  return Math.floor((Date.parse(thursday) - Date.parse(january)) / (7 * 86_400_000)) + 1;
}

/** Represent independent styling states with presence attributes. */
export const flag = (condition: boolean) => (condition ? "" : undefined);
