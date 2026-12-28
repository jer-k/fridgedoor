import { expect, it } from "@effect/vitest";
import {
  DateValue,
  FloatingValue,
  UtcValue,
  ZonedValue,
  instant,
  type Event,
  type Override,
  type TimeValue,
} from "@fridgedoor/calendar/model";
import { StoredCalendar, StoredEvent } from "@fridgedoor/domain/calendar";
import { Result } from "effect";
import {
  canReschedule,
  proposedSchedule,
  scheduleLabel,
  scheduleTarget,
  type ScheduleSelection,
} from "../../src/calendar/schedule-change.ts";

import { prepareSeriesEdit, seriesOccurrence } from "../../src/calendar/series-edit-validator.ts";

const ny = "America/New_York";

const la = "America/Los_Angeles";

const uid = "fridgedoor-11112222-1234-4abc-9abc-123456789abc";

const timed = (value: string, timeZone = ny) => ZonedValue.make({ value, timeZone });

const day = (value: string) => DateValue.make({ value });

const calendar = StoredCalendar.make({
  value: { id: "family", name: "Family", timeZone: ny, colour: "#112233" },
  source: "local",
  ownerId: null,
  version: "v1",
});

const master = {
  uid,
  calendarId: "family",
  title: "Swimming",
  start: timed("2026-03-01T02:30:00"),
  duration: "PT1H",
  rrule: { freq: "WEEKLY" },
} as const;

function selected(
  event: Event,
  recurrenceId: TimeValue,
  zone = ny,
  overrides: ReadonlyArray<Override> = [],
) {
  const stored = StoredEvent.make({ version: "v1", value: { event, overrides } });
  const occurrence = seriesOccurrence(stored, recurrenceId, zone);

  if (occurrence === undefined) throw new Error("Expected a selected occurrence.");

  const selection: ScheduleSelection = {
    calendar,
    occurrence,
    zone,
    target: scheduleTarget(occurrence, zone, false),
  };

  return { selection, stored };
}

it("distinguishes unsupported recurrence from a changed one-off", () => {
  const { selection, stored } = selected(
    { ...master, rrule: { freq: "WEEKLY", interval: 2 } },
    master.start,
  );

  const target = { ...selection.target, clock: "09:00" };

  expect(proposedSchedule(selection, stored, target, "this")).toEqual(
    Result.fail("This repeating schedule can’t be moved or resized here."),
  );

  const override = {
    recurrenceId: master.start,
    cancelled: false,
    patch: { dtstamp: "2026-03-01T00:00:00Z" },
  };

  const imported = selected(master, master.start, ny, [override]);

  expect(proposedSchedule(imported.selection, imported.stored, target, "this")).toEqual(
    Result.fail("This repeating schedule can’t be moved or resized here."),
  );

  const { rrule: _rrule, ...oneOff } = { ...master, uid: "local-event" };
  const local = selected(oneOff, oneOff.start);

  const changed = {
    ...local.stored,
    value: { ...local.stored.value, event: { ...oneOff, title: "New title" } },
  };

  expect(canReschedule(calendar, local.selection.occurrence)).toBe(true);
  expect(proposedSchedule(local.selection, changed, target, "this")).toEqual(
    Result.fail("This event changed. Reopen it to review the current time."),
  );
});

it.each([
  ["MONTHLY", "2026-01-28", "2026-02-28", "2026-03-01"],
  ["MONTHLY", "2026-01-31", "2026-03-31", "2026-04-30"],
  ["YEARLY", "2024-02-28", "2025-02-28", "2025-03-01"],
] as const)(
  "checks the revised %s rule against the requested slot",
  (freq, first, date, destination) => {
    const timedSeries = selected(
      { ...master, start: timed(first + "T09:00:00"), rrule: { freq } },
      timed(date + "T09:00:00"),
    );

    const { duration: _duration, ...details } = master;
    const allDaySeries = selected({ ...details, start: day(first), rrule: { freq } }, day(date));

    for (const { selection, stored } of [timedSeries, allDaySeries]) {
      const target = { ...selection.target, day: destination };

      expect(proposedSchedule(selection, stored, target, "all")).toEqual(
        Result.fail(
          "This time would not occur in the revised series. Choose This event or another time.",
        ),
      );
      expect(
        Result.getOrThrow(
          proposedSchedule(selection, stored, target, "this"),
        ).value.start.value.slice(0, 10),
      ).toBe(destination);
      expect(
        Result.getOrThrow(
          proposedSchedule(selection, stored, target, "following"),
        ).value.start.value.slice(0, 10),
      ).toBe(destination);
    }
  },
);

it("accepts a monthly series move when the translated slot has the requested interval", () => {
  const event = {
    ...master,
    start: timed("2026-01-31T09:00:00"),
    rrule: { freq: "MONTHLY" },
  } as const;

  const { selection, stored } = selected(event, timed("2026-03-31T09:00:00"));
  const target = { ...selection.target, day: "2026-03-30", clock: "10:00" };
  const { value } = Result.getOrThrow(proposedSchedule(selection, stored, target, "all"));

  expect(value.start).toEqual(timed("2026-01-30T10:00:00"));
  expect(selected(value, timed("2026-03-30T10:00:00")).selection.occurrence).toMatchObject({
    recurrenceId: timed("2026-03-30T10:00:00"),
    startInstant: "2026-03-30T14:00:00Z",
    endInstant: "2026-03-30T15:00:00Z",
  });
});

it.each(["this", "following", "all"] as const)(
  "retains the nominal gap start when resizing %s",
  (scope) => {
    const { selection, stored } = selected(master, timed("2026-03-08T02:30:00"));
    const target = { resize: true, day: "2026-03-08", clock: "05:00" };

    const { value, draft, zone } = Result.getOrThrow(
      proposedSchedule(selection, stored, target, scope),
    );

    const prepared = Result.getOrThrow(
      prepareSeriesEdit(
        stored,
        selection.occurrence,
        scope,
        draft,
        zone,
        "fridgedoor-11112222-1234-4abc-9abc-123456789abd",
        value,
      ),
    );

    expect(prepared.scope).toEqual(scope);
    expect(prepared.patch?.end).toEqual(value.end);
    expect(prepared.patch?.start).toEqual(scope === "this" ? value.start : undefined);
    const date = scope === "all" ? "2026-03-01" : target.day;

    expect(value.start).toEqual(timed(date + "T02:30:00"));
    expect(selected(value, timed("2026-03-08T02:30:00")).selection.occurrence).toMatchObject({
      recurrenceId: timed("2026-03-08T02:30:00"),
      startInstant: "2026-03-08T07:30:00Z",
      endInstant: "2026-03-08T09:00:00Z",
    });

    if (scope !== "this") {
      expect(selected(value, timed("2026-03-15T02:30:00")).selection.occurrence).toMatchObject({
        startInstant: "2026-03-15T06:30:00Z",
        endInstant: "2026-03-15T08:00:00Z",
      });
    }
  },
);

it.each(["2026-03-08", "2026-11-01"])("rejects a skipped or repeated board time on %s", (date) => {
  const { selection, stored } = selected(
    { ...master, start: timed(date + "T12:00:00") },
    timed(date + "T12:00:00"),
  );

  const target = { ...selection.target, clock: date === "2026-03-08" ? "02:30" : "01:30" };

  expect(proposedSchedule(selection, stored, target, "all")).toEqual(
    Result.fail("That time is skipped or repeated in America/New_York. Choose another time."),
  );
  expect(scheduleLabel(selection.occurrence, ny, "en-US", target)).toBeNull();
});

it.each([
  [
    "keeps the seconds an event has",
    "2026-03-02T16:30:15",
    "PT1H",
    "en-US",
    "Mar 2, 2026 · 4:30:15\u00a0PM – 5:30:15\u00a0PM",
  ],
  [
    "gives both offsets when the clocks change inside the range",
    "2026-03-08T01:30:00",
    "PT2H",
    "en-US",
    "Mar 8, 2026 · 1:30\u00a0AM UTC-05:00 – 4:30\u00a0AM UTC-04:00",
  ],
  [
    "keeps a 24-hour locale on 24 hours",
    "2026-03-02T16:30:00",
    "PT1H",
    "en-GB",
    "2 Mar 2026 · 16:30 – 17:30",
  ],
] as const)("%s in the schedule label", (_name, start, duration, locale, label) => {
  const event = { ...master, start: timed(start), duration };
  const { selection } = selected(event, event.start);

  expect(scheduleLabel(selection.occurrence, ny, locale)).toBe(label);
});

it("rejects a move whose revised master would land in a clock gap", () => {
  const { selection, stored } = selected(master, timed("2026-03-15T02:30:00"));
  const target = { ...selection.target, day: "2026-03-22" };

  expect(proposedSchedule(selection, stored, target, "all")).toEqual(
    Result.fail("The first event falls in a clock change. Choose another time."),
  );
  expect(Result.isSuccess(proposedSchedule(selection, stored, target, "following"))).toBe(true);
});

it("rejects a following move before the split when earlier occurrences exist", () => {
  const { selection, stored } = selected(master, timed("2026-03-15T02:30:00"));
  const target = { ...selection.target, day: "2026-03-14" };

  expect(proposedSchedule(selection, stored, target, "following")).toEqual(
    Result.fail("Start on or after the original occurrence date, or choose another scope."),
  );
  expect(Result.isSuccess(proposedSchedule(selection, stored, target, "this"))).toBe(true);
});

it("keeps both saved zones when resizing from a different board zone", () => {
  const { duration: _duration, ...details } = master;

  const event = {
    ...details,
    start: timed("2026-03-01T09:00:00"),
    end: timed("2026-03-01T07:00:00", la),
  };

  const { selection, stored } = selected(event, timed("2026-03-08T09:00:00"), "UTC");
  const target = { resize: true, day: "2026-03-08", clock: "14:30" };
  const { value } = Result.getOrThrow(proposedSchedule(selection, stored, target, "following"));

  expect(value.start).toEqual(timed("2026-03-08T09:00:00"));
  expect(value.end).toEqual(timed("2026-03-08T07:30:00", la));
  expect(selected(value, timed("2026-03-08T09:00:00"), "UTC").selection.occurrence).toMatchObject({
    startInstant: "2026-03-08T13:00:00Z",
    endInstant: "2026-03-08T14:30:00Z",
  });
});

it("uses the board zone for a floating end of a named series", () => {
  const { duration: _duration, ...details } = master;

  const event = {
    ...details,
    start: timed("2026-03-01T09:00:00"),
    end: FloatingValue.make({ value: "2026-03-01T07:00:00" }),
  };

  const { selection, stored } = selected(event, timed("2026-03-08T09:00:00"), la);
  const target = { resize: true, day: "2026-03-08", clock: "07:30" };
  const { value, zone } = Result.getOrThrow(proposedSchedule(selection, stored, target, "all"));

  expect(zone).toBe(la);
  expect(value.end).toEqual(FloatingValue.make({ value: "2026-03-01T07:30:00" }));
  expect(selected(value, timed("2026-03-08T09:00:00"), la).selection.occurrence).toMatchObject({
    endInstant: "2026-03-08T14:30:00Z",
  });
});

it("retains the later end instant of a fold and rejects a move that would shift the series to UTC", () => {
  const { selection, stored } = selected(
    { ...master, start: timed("2026-11-01T00:30:00") },
    timed("2026-11-01T00:30:00"),
    "UTC",
  );

  const target = { resize: true, day: "2026-11-01", clock: "06:30" };
  const { value } = Result.getOrThrow(proposedSchedule(selection, stored, target, "all"));

  expect(value.end).toEqual(UtcValue.make({ value: "2026-11-01T06:30:00Z" }));
  expect(
    Result.isFailure(proposedSchedule(selection, stored, { ...target, resize: false }, "all")),
  ).toBe(true);
  expect(
    Result.getOrThrow(proposedSchedule(selection, stored, { ...target, resize: false }, "this"))
      .value.start,
  ).toEqual(UtcValue.make({ value: "2026-11-01T06:30:00Z" }));
});

it("resizes a moved override only on its own effective start", () => {
  const recurrenceId = timed("2026-03-08T02:30:00");
  const moved = timed("2026-03-09T10:00:00");
  const overrides = [{ recurrenceId, cancelled: false, patch: { start: moved, title: "Makeup" } }];
  const { selection, stored } = selected(master, recurrenceId, ny, overrides);
  const target = { resize: true, day: "2026-03-09", clock: "11:30" };

  expect(
    Result.getOrThrow(proposedSchedule(selection, stored, target, "this")).value,
  ).toMatchObject({
    title: "Makeup",
    start: moved,
    end: timed("2026-03-09T11:30:00"),
  });
  expect(Result.isFailure(proposedSchedule(selection, stored, target, "following"))).toBe(true);
  expect(Result.isFailure(proposedSchedule(selection, stored, target, "all"))).toBe(true);
});

it("rejects a selected slot that would land on a saved cancellation", () => {
  const event = { ...master, start: timed("2026-03-01T09:00:00") };
  const cancelled = { recurrenceId: timed("2026-03-15T09:00:00"), cancelled: true };
  const { selection, stored } = selected(event, timed("2026-03-08T09:00:00"), ny, [cancelled]);
  const target = { ...selection.target, day: "2026-03-15" };

  expect(proposedSchedule(selection, stored, target, "all")).toEqual(
    Result.fail(
      "This time would not occur in the revised series. Choose This event or another time.",
    ),
  );
  expect(Result.isSuccess(proposedSchedule(selection, stored, target, "this"))).toBe(true);
});

it("moves an untitled point event without inventing a duration", () => {
  const event = {
    uid: "local-point",
    calendarId: "family",
    title: "",
    start: timed("2026-03-08T02:30:00"),
  };

  const { selection, stored } = selected(event, event.start, "UTC");
  const target = { ...selection.target, clock: "09:00" };
  const { value } = Result.getOrThrow(proposedSchedule(selection, stored, target, "this"));

  expect(value).toEqual({ ...event, start: timed("2026-03-08T05:00:00") });
  expect(scheduleLabel(selection.occurrence, "UTC", "en-US", target)).toMatch(/ · 9:00\u00a0AM$/u);

  const resized = Result.getOrThrow(
    proposedSchedule(selection, stored, { ...target, resize: true }, "this"),
  );

  expect(resized.value.start).toEqual(event.start);
  expect(resized.value.end).toEqual(timed("2026-03-08T05:00:00"));
});

it("moves a multi-day event by date without changing its implicit span", () => {
  const event = { ...master, start: day("2026-03-07"), duration: "P2D" };
  const { selection, stored } = selected(event, event.start, la);
  const target = { ...selection.target, day: "2026-03-08" };
  const { value } = Result.getOrThrow(proposedSchedule(selection, stored, target, "all"));

  expect(value).toEqual({ ...event, start: day("2026-03-08") });
  const occurrence = selected(value, day(target.day), la).selection.occurrence;

  expect(occurrence.end).toEqual(day("2026-03-10"));
  expect(
    instant(occurrence.start, la).until(instant(occurrence.end, la), { largestUnit: "hours" })
      .hours,
  ).toBe(47);
});

it.each(["this", "all"] as const)(
  "refuses a move that would push the end beyond the last supported year for %s",
  (scope) => {
    const { selection, stored } = selected(
      { ...master, start: timed(master.start.value, "UTC") },
      timed("2026-03-15T02:30:00", "UTC"),
      "UTC",
    );

    expect(
      proposedSchedule(
        selection,
        stored,
        { day: "9999-12-31", clock: "23:55", resize: false },
        scope,
      ),
    ).toEqual(Result.fail("Choose a date within the calendar’s range."));
  },
);

it.each(["this", "following", "all", "one-off"] as const)(
  "checks the local end for %s even if the UTC end still fits",
  (scope) => {
    const zone = "Asia/Tokyo";

    const event = {
      uid,
      calendarId: "family",
      title: "Train",
      start: timed("2026-03-01T10:00:00", zone),
      end: UtcValue.make({ value: "2026-03-01T02:00:00Z" }),
    };

    const { selection, stored } =
      scope === "one-off"
        ? selected(event, event.start, zone)
        : selected(
            { ...event, rrule: { freq: "WEEKLY" } },
            timed("2026-03-15T10:00:00", zone),
            zone,
          );

    const move = (clock: string) =>
      proposedSchedule(
        selection,
        stored,
        { day: "9999-12-31", clock, resize: false },
        scope === "one-off" ? "this" : scope,
      );

    expect(Result.isSuccess(move("22:55"))).toBe(true);
    expect(move("23:55")).toEqual(Result.fail("Choose a date within the calendar’s range."));
  },
);

it("preserves a 23-hour move even when the nominal day would exceed year 9999", () => {
  const zone = "Europe/Paris";
  const start = timed("2026-03-28T10:00:00", zone);

  const { selection, stored } = selected(
    { uid, calendarId: "family", title: "Stopover", start, duration: "P1D" },
    start,
    zone,
  );

  const moved = Result.getOrThrow(
    proposedSchedule(
      selection,
      stored,
      { day: "9999-12-31", clock: "00:30", resize: false },
      "this",
    ),
  );

  expect(moved.value.end).toEqual(timed("9999-12-31T23:30:00", zone));
});
