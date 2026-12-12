import { expect, it } from "@effect/vitest";
import { recurrenceKey } from "@fridgedoor/calendar/model";
import type { PreparationChecklist } from "@fridgedoor/domain/departure-preparation";
import { departureDuration, preparationForDeparture } from "../../src/today/today-departure.ts";
import { timed } from "./today-fixtures.ts";

it("pairs only matching departure and preparation snapshots, including after a restore", () => {
  const occurrence = timed("Visit", "2026-03-08T10:15:00Z", "2026-03-08T11:15:00Z");
  const revisions = { eventVersion: "original", travelVersion: "saved" };

  const departure = {
    ...revisions,
    occurrence,
    departureInstant: "2026-03-08T09:15:00Z",
    travelMinutes: 60,
  };

  const checklist = {
    ...revisions,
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
    { title: "Soccer" },
    { travelMinutes: 35 },
    { startInstant: "2026-03-08T10:45:00Z" },
    { calendarId: "other" },
    { uid: "other" },
    { recurrenceKey: "instant:2026-03-09T10:15:00Z" },
    { departureInstant: "2026-03-08T09:45:00Z" },
  ].map((change) => ({ ...checklist, departure: { ...checklist.departure, ...change } }));

  similar.push(
    { ...checklist, eventVersion: "restored" },
    { ...checklist, travelVersion: "reset" },
  );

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
