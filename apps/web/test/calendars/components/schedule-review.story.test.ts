import { PreparationUnavailable } from "@fridgedoor/domain/departure-preparation";
import { ZonedValue } from "@fridgedoor/calendar/model";
import { StoredCalendar, StoredEvent } from "@fridgedoor/domain/calendar";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Story } from "effect/ui/testing";
import { CalendarReadFailed } from "#calendars/queries/calendar-read-failed";
import { scheduleTarget } from "#domain/calendars/schedule-change";
import {
  SaveScheduleChange,
  ScheduleReviewEvents as Events,
  ScheduleReviewMessage as Message,
  ScheduleReviewNoDeps,
} from "#calendars/components/schedule-review";
import { seriesOccurrence } from "#domain/calendars/series-edit-validator";

const zone = "America/New_York";

const at = (value: string) => ZonedValue.make({ value, timeZone: zone });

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
  start: at("2026-12-12T09:00:00"),
  duration: "PT1H",
} as const;

const stored = StoredEvent.make({ version: "v1", value: { event, overrides: [] } });

const occurrence = seriesOccurrence(stored, event.start, zone);

if (occurrence === undefined) throw new Error("Expected the event's occurrence");

const original = scheduleTarget(occurrence, zone, false);

const dragged = { ...original, clock: "11:00" };

const props = {
  selection: { calendar, occurrence, zone, target: dragged },
  current: true,
  calendarState: "ready",
  zoneConfirmed: true,
  triggerId: "event",
  dialogId: "schedule",
  locale: "en-US",
} as const;

const unavailable = PreparationUnavailable.make({ reason: "noTravel" });

const opened = (links: ReadonlyArray<string> = [], target = dragged) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ScheduleReviewNoDeps, {
      ...props,
      selection: { ...props.selection, target },
    });

    story
      .loaded("stored", stored)
      .loaded("preparation", unavailable)
      .send(Message.LoadedReview({ stored, checklist: null, links }));

    return story;
  });

const later = Message.ChangedTarget({ ...dragged, clock: "12:30" });

const stale =
  "The event or its checklist changed. Close this review and check the latest schedule.";

const unknown = "The save could not be confirmed. Check the latest schedule before trying again.";

it.effect("closes without asking after restoring the opened or dragged time", () =>
  Effect.gen(function* () {
    for (const [target, clock] of [
      [original, "09:00"],
      [dragged, "11:00"],
      [dragged, "11:00:00"],
    ] as const) {
      const story = yield* opened([], target);

      story
        .send(later)
        .send(Message.ChangedTarget({ ...target, clock }))
        .send(Message.RequestedClose())
        .emitted(Events.Closed({ changed: false }));
      expect(story.model.asking).toBe(false);
    }
  }),
);

it.effect("asks about the day, the time, move or resize, and ticked link removal", () =>
  Effect.gen(function* () {
    const changes = [
      later,
      Message.ChangedTarget({ ...dragged, day: "2026-12-13" }),
      Message.ChangedTarget({ ...dragged, resize: true }),
      Message.AcknowledgedLinkLoss({ checked: true }),
    ];

    for (const change of changes) {
      const story = yield* opened(["Pack towels"]);

      story.send(change).send(Message.RequestedClose());
      expect(story.model.asking, change._tag).toBe(true);
      story.send(Message.ClickedKeepEditing());
      expect(story.model.asking).toBe(false);
      story
        .send(Message.RequestedClose())
        .send(Message.ClickedDiscard())
        .emitted(Events.Closed({ changed: false }));
    }
  }),
);

it.effect("asks about a repeating event's choice of which events change", () =>
  Effect.gen(function* () {
    const series = StoredEvent.make({
      version: "v1",
      value: {
        event: {
          ...event,
          uid: "fridgedoor-11112222-1234-4abc-9abc-123456789abc",
          rrule: { freq: "WEEKLY" },
        },
        overrides: [],
      },
    });

    const first = seriesOccurrence(series, event.start, zone);

    if (first === undefined) throw new Error("Expected the series' first occurrence");

    const story = yield* Story.make(ScheduleReviewNoDeps, {
      ...props,
      selection: { calendar, occurrence: first, zone, target: dragged },
    });

    story
      .loaded("stored", series)
      .loaded("preparation", unavailable)
      .loaded("checked", { version: "v1", occurrence: first, timeZone: zone })
      .send(Message.LoadedReview({ stored: series, checklist: null, links: [] }))
      .send(Message.ChangedScope({ scope: "all" }))
      .send(Message.RequestedClose());
    expect(story.model.asking).toBe(true);
    story
      .send(Message.ClickedKeepEditing())
      .send(Message.ChangedScope({ scope: "this" }))
      .send(Message.RequestedClose())
      .emitted(Events.Closed({ changed: false }));
  }),
);

it.effect("never asks from its own button, and reports the same as Escape did", () =>
  Effect.gen(function* () {
    const story = yield* opened();

    story
      .send(later)
      .send(Message.ClickedClose())
      .emitted(Events.Closed({ changed: false }));
    expect(story.model.asking).toBe(false);
  }),
);

it.effect("asks again after a save that can be tried again", () =>
  Effect.gen(function* () {
    const story = yield* opened();

    story
      .send(later)
      .send(Message.FailedWrite({ issue: "Couldn’t load repeating event rules. Try again." }))
      .send(Message.RequestedClose());
    expect(story.model.asking).toBe(true);
  }),
);

it.effect("has nothing to ask about after an unconfirmed or refused save", () =>
  Effect.gen(function* () {
    for (const [issue, changed] of [
      [unknown, true],
      [stale, false],
    ] as const) {
      const story = yield* opened();

      story
        .send(later)
        .send(Message.FailedWrite({ issue }))
        .send(Message.RequestedClose())
        .emitted(Events.Closed({ changed }));
      expect(story.model.asking).toBe(false);
    }
  }),
);

it.effect("has nothing to ask about once the event changed or was deleted elsewhere", () =>
  Effect.gen(function* () {
    const peer = yield* opened();

    peer
      .send(later)
      .loaded("stored", StoredEvent.make({ ...stored, version: "v2" }))
      .send(Message.RequestedClose())
      .emitted(Events.Closed({ changed: false }));

    const deleted = yield* opened();

    deleted
      .send(later)
      .loadFailed("stored", new CalendarReadFailed({ permanent: true }))
      .send(Message.RequestedClose())
      .emitted(Events.Closed({ changed: false }));
  }),
);

it.effect("still asks when the event only couldn't be read for now", () =>
  Effect.gen(function* () {
    const story = yield* opened();

    story
      .send(later)
      .loadFailed("stored", new CalendarReadFailed({ permanent: false }))
      .send(Message.RequestedClose());
    expect(story.model.asking).toBe(true);
  }),
);

it.effect("closes after saving without asking", () =>
  Effect.gen(function* () {
    const story = yield* opened();

    story
      .send(later)
      .send(Message.FinishedWrite({ events: [StoredEvent.make({ ...stored, version: "v2" })] }))
      .send(Message.RequestedClose())
      .emitted(Events.Closed({ changed: true }));
    expect(story.model.asking).toBe(false);
  }),
);

it.effect("asks about a half-typed day, and not about the opened day typed again", () =>
  Effect.gen(function* () {
    const story = yield* opened();

    story
      .send(Message.EditedDate({ input: { text: "12/12/2026", attempted: false } }))
      .send(Message.RequestedClose())
      .emitted(Events.Closed({ changed: false }));
    expect(story.model.asking).toBe(false);

    for (const text of ["12/1", "", "12/13/2026"]) {
      const edited = yield* opened();

      edited
        .send(Message.EditedDate({ input: { text, attempted: false } }))
        .send(Message.RequestedClose());
      expect(edited.model.asking, text).toBe(true);
    }
  }),
);

it.effect("does not save an emptied or half-typed day, and marks it to say why", () =>
  Effect.gen(function* () {
    for (const text of ["12/1", ""]) {
      const story = yield* opened();

      story
        .send(Message.EditedDate({ input: { text, attempted: false } }))
        .send(Message.ClickedSave());
      expect(story.model.busy, text).toBe(false);
      expect(story.model.date, text).toEqual({ text, attempted: true });
    }
  }),
);

it.effect("saves a day typed but not yet committed, and keeps the unedited seconds", () =>
  Effect.gen(function* () {
    const story = yield* opened([], { ...dragged, clock: "11:00:15" });

    story
      .send(Message.EditedDate({ input: { text: "12/13/2026", attempted: false } }))
      .send(Message.ClickedSave());
    expect(story.model.busy).toBe(true);
    expect(story.model.target).toEqual({ ...dragged, day: "2026-12-13", clock: "11:00:15" });
    story.resolve(SaveScheduleChange, [stored]);
  }),
);
