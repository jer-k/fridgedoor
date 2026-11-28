import { Calendar, DateValue, Event, FloatingValue, UtcValue, ZonedValue } from "./model.ts";

export const date = (value: string): typeof DateValue.Type => DateValue.make({ value });

export const floating = (value: string): typeof FloatingValue.Type => FloatingValue.make({ value });

export const utc = (value: string): typeof UtcValue.Type => UtcValue.make({ value });

export const zoned = (value: string, timeZone: string): typeof ZonedValue.Type =>
  ZonedValue.make({ value, timeZone });

export function calendar(fields: Partial<Calendar> = {}): Calendar {
  return Calendar.make({
    id: "test-calendar",
    name: "Test calendar",
    colour: "#808080",
    timeZone: "UTC",
    ...fields,
  });
}

export function event(fields: Partial<Event> = {}): Event {
  return Event.make({
    uid: "test-event",
    calendarId: "test-calendar",
    title: "Test event",
    start: utc("2026-01-01T09:00:00Z"),
    ...fields,
  });
}
