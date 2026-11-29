import { Calendar, DateValue, Event, FloatingValue, UtcValue, ZonedValue } from "./model.ts";

/** Build a fixture all-day date from a Gregorian YYYY-MM-DD string. */
export const date = (value: string): typeof DateValue.Type => DateValue.make({ value });

/** Build a fixture wall time with no zone or UTC offset. */
export const floating = (value: string): typeof FloatingValue.Type => FloatingValue.make({ value });

/** Build a fixture instant from a second-precision timestamp ending in Z. */
export const utc = (value: string): typeof UtcValue.Type => UtcValue.make({ value });

/** Build a fixture wall time in the specified named IANA zone. */
export const zoned = (value: string, timeZone: string): typeof ZonedValue.Type =>
  ZonedValue.make({ value, timeZone });

/** Create validated calendar fixtures with UTC and the default event fixture’s calendar ID unless overridden. */
export function calendar(fields: Partial<Calendar> = {}): Calendar {
  return Calendar.make({
    id: "test-calendar",
    name: "Test calendar",
    colour: "#808080",
    timeZone: "UTC",
    ...fields,
  });
}

/** Create a validated master fixture starting at 09:00 UTC on 2026-01-01 by default. */
export function event(fields: Partial<Event> = {}): Event {
  return Event.make({
    uid: "test-event",
    calendarId: "test-calendar",
    title: "Test event",
    start: utc("2026-01-01T09:00:00Z"),
    ...fields,
  });
}
