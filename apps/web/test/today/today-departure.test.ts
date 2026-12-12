import { expect, it } from "@effect/vitest";
import { recurrenceKey } from "@fridgedoor/calendar/model";
import type { PreparationChecklist } from "@fridgedoor/domain/departure-preparation";
import { departureDuration, preparationForDeparture } from "../../src/today/today-departure.ts";
import { timed } from "./today-fixtures.ts";

it("joins preparation by calendar, UID, original occurrence key and departure instant", () => {
  const occurrence = timed("Visit", "2026-03-08T10:15:00Z", "2026-03-08T11:15:00Z");
  const departure = { occurrence, departureInstant: "2026-03-08T09:15:00Z", travelMinutes: 60 };

  const checklist = {
    departure: {
      calendarId: occurrence.event.calendarId,
      uid: occurrence.uid,
      recurrenceKey: recurrenceKey(occurrence.recurrenceId),
      title: occurrence.event.title,
      startInstant: occurrence.startInstant,
      departureInstant: departure.departureInstant,
      travelMinutes: departure.travelMinutes,
    },
    items: [],
    progress: { pending: 0, done: 0, skipped: 0 },
  } satisfies typeof PreparationChecklist.Type;

  const similar = [
    { calendarId: "other" },
    { uid: "other" },
    { recurrenceKey: "instant:2026-03-09T10:15:00Z" },
    { departureInstant: "2026-03-08T09:45:00Z" },
  ].map((change) => ({ ...checklist, departure: { ...checklist.departure, ...change } }));

  expect(preparationForDeparture(departure, similar)).toBeUndefined();
  expect(preparationForDeparture(departure, [...similar, checklist])).toBe(checklist);
});

it("uses elapsed time across the spring clock change and rounds up the last partial minute", () => {
  expect(departureDuration("2026-03-08T10:15:00Z", "2026-03-08T09:45:00Z", "en-US")).toBe(
    "in 30 min",
  );
  expect(departureDuration("2026-03-08T10:15:00Z", "2026-03-08T10:14:59Z", "en-US")).toBe(
    "in 1 min",
  );
});
