import { ZonedValue } from "@fridgedoor/calendar/model";
import { StoredCalendar, StoredEvent } from "@fridgedoor/domain/calendar";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Story } from "effect/ui/testing";
import { scheduleTarget } from "../../src/calendar/schedule-change.ts";
import { seriesOccurrence } from "../../src/calendar/series-edit-validator.ts";
import { CalendarPageNoDeps, PageMessage as Message } from "../../src/pages/calendar.ts";
import { AppRoute } from "../../src/routes.ts";

const zone = "America/New_York";

const start = ZonedValue.make({ value: "2026-12-12T09:00:00", timeZone: zone });

const calendar = StoredCalendar.make({
  value: { id: "family", name: "Family", timeZone: zone, colour: "#112233" },
  source: "local",
  ownerId: null,
  version: "v1",
});

const event = {
  uid: "swimming",
  calendarId: "family",
  title: "Swimming",
  start,
  duration: "PT1H",
} as const;

const occurrence = seriesOccurrence(
  StoredEvent.make({ version: "v1", value: { event, overrides: [] } }),
  start,
  zone,
);

if (occurrence === undefined) throw new Error("Expected the event's occurrence");

const review = {
  occurrence,
  calendar,
  zone,
  triggerId: "event",
  target: scheduleTarget(occurrence, zone, false),
};

const props = {
  timeZone: zone,
  route: AppRoute.Calendar({ search: { date: "2026-12-12", calendarView: "week" } }),
};

it.effect("sends focus to the page title after a turn to phone size and straight back", () =>
  Effect.gen(function* () {
    for (const [dayCount, lost] of [
      [7, true],
      [1, false],
    ] as const) {
      const story = yield* Story.make(CalendarPageNoDeps, props);

      story
        .loaded("calendars", [calendar])
        .loaded("members", [])
        .send(Message.OpenedReview({ ...review, dayCount }))
        .send(Message.ChangedCalendarWidth({ compact: true }))
        .send(Message.ChangedCalendarWidth({ compact: false }))
        .send(Message.ClosedReview({ changed: false }));
      expect(story.model.returnToCalendar, `${dayCount} days`).toBe(lost);
    }
  }),
);
