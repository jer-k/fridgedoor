import { Predicate, Result } from "effect";
import fc from "fast-check";
import { assert, describe, it } from "vitest";
import { GoogleEvent } from "../../src/google-api.ts";
import {
  GoogleChange,
  googleRecurrence,
  googleTime,
  mapGoogleEvent,
} from "../../src/google-events.ts";
import { expand } from "../../src/recurrence.ts";
import type { Event, Override } from "../../src/model.ts";
import { RemoteMaster } from "../../src/sql/model.ts";
import type { RemoteItem } from "../../src/sql/model.ts";
import { date, utc, zoned } from "../../src/testing.ts";
import { instant, recurrenceKey } from "../../src/time.ts";
import { allDay, timed } from "./fake-google.ts";
import type { GoogleEventJson } from "./fake-google.ts";

const la = "America/Los_Angeles";

const context = { calendarId: "family", timeZone: la };

const decode = (json: GoogleEventJson) => GoogleEvent.make(json);

const upsert = (change: GoogleChange): RemoteItem => {
  if (!GoogleChange.$is("Upsert")(change)) throw new Error("Expected an upsert");

  return change.item;
};

const master = (change: GoogleChange): Event => {
  const { entry } = upsert(change);

  if (!Predicate.isTagged(entry, "Master")) throw new Error("Expected a master");

  return entry.event;
};

const instance = (change: GoogleChange) => {
  const { entry } = upsert(change);

  if (!Predicate.isTagged(entry, "Instance")) throw new Error("Expected an instance");

  return entry;
};

const map = (json: GoogleEventJson) => mapGoogleEvent(decode(json), context);

describe("Google time mapping", () => {
  it("keeps wall time in the event zone across the March DST change", () => {
    assert.deepEqual(
      googleTime(timed("2026-03-08T17:00:00Z", la), "UTC"),
      zoned("2026-03-08T10:00:00", la),
    );
    assert.deepEqual(
      googleTime(timed("2026-03-07T10:00:00-08:00", la), "UTC"),
      zoned("2026-03-07T10:00:00", la),
    );
  });

  it("keeps the later 1:30 in November's repeated hour as UTC", () => {
    assert.deepEqual(
      googleTime(timed("2026-11-01T01:30:00-07:00", la), "UTC"),
      zoned("2026-11-01T01:30:00", la),
    );
    assert.deepEqual(
      googleTime(timed("2026-11-01T01:30:00-08:00", la), "UTC"),
      utc("2026-11-01T09:30:00Z"),
    );
  });

  it("falls back to the calendar zone, then UTC, and truncates fractional seconds", () => {
    assert.deepEqual(
      googleTime(timed("2026-06-01T12:00:00.750+02:00"), "Europe/Berlin"),
      zoned("2026-06-01T12:00:00", "Europe/Berlin"),
    );
    assert.deepEqual(
      googleTime(timed("2026-06-01T12:00:00+02:00", "Not/AZone"), "Europe/Berlin"),
      zoned("2026-06-01T12:00:00", "Europe/Berlin"),
    );
    assert.deepEqual(
      googleTime(timed("2026-06-01T12:00:00+02:00"), "Not/AZone"),
      utc("2026-06-01T10:00:00Z"),
    );
  });

  it("maps all-day dates without a zone", () => {
    assert.deepEqual(googleTime(allDay("2026-02-28"), la), date("2026-02-28"));
  });

  it("resolves every timed value to the instant Google sent", () => {
    const zones = ["America/Los_Angeles", "Europe/London", "Australia/Lord_Howe", "Asia/Kolkata"];

    fc.assert(
      fc.property(
        fc.integer({ min: Date.UTC(2000, 0, 1) / 1000, max: Date.UTC(2040, 0, 1) / 1000 }),
        fc.constantFrom(...zones),
        fc.constantFrom(...zones),
        (seconds, eventZone, offsetZone) => {
          const at = Temporal.Instant.fromEpochMilliseconds(seconds * 1000);
          const text = at.toZonedDateTimeISO(offsetZone).toString({ timeZoneName: "never" });
          const value = googleTime(timed(text, eventZone), "UTC");

          return instant(value, "UTC").equals(at);
        },
      ),
    );
  });
});

describe("Google recurrence mapping", () => {
  it("parses RRULE, EXDATE and RDATE lines against a zoned start", () => {
    const fields = googleRecurrence(
      [
        "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260330T165959Z",
        "EXDATE;TZID=America/Los_Angeles:20260316T090000",
        "RDATE;TZID=America/Los_Angeles:20260318T090000",
      ],
      zoned("2026-03-02T09:00:00", la),
    );

    assert.deepEqual(fields.rrule, {
      freq: "WEEKLY",
      byDay: [{ day: "MO" }],
      until: utc("2026-03-30T16:59:59Z"),
    });
    assert.deepEqual(fields.exdates, [zoned("2026-03-16T09:00:00", la)]);
    assert.deepEqual(fields.rdates, [zoned("2026-03-18T09:00:00", la)]);
  });

  it("rejects lines that could inject other iCalendar content", () => {
    assert.throws(() =>
      googleRecurrence(
        ["RRULE:FREQ=DAILY\r\nEND:VEVENT\r\nBEGIN:VEVENT"],
        zoned("2026-03-02T09:00:00", la),
      ),
    );
    assert.equal(
      map({
        id: "injected",
        start: timed("2026-03-02T09:00:00-08:00", la),
        recurrence: ["X-INJECT:1"],
      })._tag,
      "Skip",
    );
  });
});

describe("Google event mapping", () => {
  it("maps a single timed event by iCalUID with its displayed fields", () => {
    const item = upsert(
      map({
        id: "single",
        etag: '"1"',
        iCalUID: "single@google.com",
        status: "tentative",
        summary: "Dentist",
        description: "Bring the form",
        location: "Main St",
        transparency: "transparent",
        start: timed("2026-04-01T09:00:00-07:00", la),
        end: timed("2026-04-01T10:00:00-07:00", la),
        attendees: [{ email: "someone@example.test" }],
      }),
    );

    assert.equal(item.id, "single");
    assert.equal(item.seriesId, "single");
    assert.equal(item.etag, '"1"');
    assert.deepEqual(
      item.entry,
      RemoteMaster.make({
        event: {
          uid: "single@google.com",
          calendarId: "family",
          title: "Dentist",
          description: "Bring the form",
          location: "Main St",
          status: "tentative",
          transparency: "transparent",
          start: zoned("2026-04-01T09:00:00", la),
          end: zoned("2026-04-01T10:00:00", la),
        },
      }),
    );
  });

  it("maps all-day events with exclusive end dates, including multi-day spans", () => {
    const event = master(
      map({
        id: "trip",
        iCalUID: "trip@google.com",
        status: "confirmed",
        summary: "Trip",
        start: allDay("2026-07-03"),
        end: allDay("2026-07-06"),
      }),
    );

    assert.deepEqual(event.start, date("2026-07-03"));
    assert.deepEqual(event.end, date("2026-07-06"));

    const occurrences = Result.getOrThrow(
      expand(event, [], { from: "2026-07-01T00:00:00Z", to: "2026-07-10T00:00:00Z", timeZone: la }),
    );

    assert.lengthOf(occurrences, 1);
  });

  it("maps a recurring all-day birthday with a date UNTIL", () => {
    const event = master(
      map({
        id: "birthday",
        summary: "Birthday",
        start: allDay("2026-02-28"),
        end: allDay("2026-03-01"),
        recurrence: ["RRULE:FREQ=YEARLY;UNTIL=20300301"],
      }),
    );

    assert.equal(event.uid, "birthday");
    assert.deepEqual(event.rrule?.until, date("2030-03-01"));
  });

  it("maps changed and cancelled instances to overrides keyed by the original start", () => {
    const series = master(
      map({
        id: "standup",
        iCalUID: "standup@google.com",
        summary: "Standup",
        start: timed("2026-03-02T09:00:00-08:00", la),
        end: timed("2026-03-02T09:15:00-08:00", la),
        recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4"],
      }),
    );

    const moved = instance(
      map({
        id: "standup_20260309T160000Z",
        iCalUID: "standup@google.com",
        recurringEventId: "standup",
        originalStartTime: timed("2026-03-09T09:00:00-07:00", la),
        summary: "Standup (late)",
        start: timed("2026-03-09T11:00:00-07:00", la),
        end: timed("2026-03-09T11:15:00-07:00", la),
      }),
    );

    const cancelled = instance(
      map({
        id: "standup_20260316T160000Z",
        status: "cancelled",
        recurringEventId: "standup",
        originalStartTime: timed("2026-03-16T09:00:00-07:00", la),
      }),
    );

    assert.deepEqual(cancelled.override, {
      recurrenceId: zoned("2026-03-16T09:00:00", la),
      cancelled: true,
    });
    assert.isUndefined(cancelled.standalone);
    assert.equal(moved.standalone?.uid, "standup_20260309T160000Z");
    assert.equal(moved.standalone?.title, "Standup (late)");

    const overrides: Override[] = [moved.override, cancelled.override];

    const occurrences = Result.getOrThrow(
      expand(series, overrides, {
        from: "2026-03-01T00:00:00Z",
        to: "2026-04-01T00:00:00Z",
        timeZone: la,
      }),
    );

    assert.deepEqual(
      occurrences.map(({ start, overridden }) => [start.value, overridden]),
      [
        ["2026-03-02T09:00:00", false],
        ["2026-03-09T11:00:00", true],
        ["2026-03-23T09:00:00", false],
      ],
    );
  });

  it("removes cancelled masters and single events and skips instances without an original start", () => {
    assert.deepEqual(map({ id: "gone", status: "cancelled" }), GoogleChange.Remove({ id: "gone" }));
    assert.equal(map({ id: "orphan", recurringEventId: "x", status: "confirmed" })._tag, "Skip");
    assert.equal(map({ id: "no-start", summary: "Missing" })._tag, "Skip");
  });

  it("moves and cancels the weekly slot whose original wall time falls in the March gap", () => {
    const series = master(
      map({
        id: "series",
        summary: "Weekly",
        start: timed("2026-01-18T02:00:00-08:00", la),
        end: timed("2026-01-18T03:00:00-08:00", la),
        recurrence: ["RRULE:FREQ=WEEKLY;COUNT=10"],
      }),
    );

    const range = { from: "2026-01-18T09:00:00Z", to: "2026-04-05T09:00:00Z", timeZone: la };
    const slots = Result.getOrThrow(expand(series, [], range));
    const slot = slots[7];
    const original = "2026-03-08T03:00:00-07:00";

    const moved = instance(
      map({
        id: "series_7",
        recurringEventId: "series",
        originalStartTime: timed(original, la),
        summary: "Moved",
        start: timed("2026-03-08T03:30:00-07:00", la),
        end: timed("2026-03-08T04:30:00-07:00", la),
      }),
    );

    const cancelled = instance(
      map({
        id: "series_7",
        recurringEventId: "series",
        originalStartTime: timed(original),
        status: "cancelled",
      }),
    );

    const gapKey = "instant:2026-03-08T10:00:00Z:gap:2026-03-08T02:00:00";
    const slotId = JSON.stringify(["series", gapKey]);
    const recurrenceId = zoned("2026-03-08T02:00:00", la);

    assert.lengthOf(slots, 10);
    assert.deepInclude(slot, {
      id: slotId,
      recurrenceId,
      startInstant: "2026-03-08T10:00:00Z",
      overridden: false,
    });
    assert.deepEqual(moved.override.recurrenceId, utc("2026-03-08T10:00:00Z"));
    assert.deepEqual(cancelled.override, {
      recurrenceId: utc("2026-03-08T10:00:00Z"),
      cancelled: true,
    });

    const expanded = Result.getOrThrow(expand(series, [moved.override], range));
    const unaffected = slots.toSpliced(7, 1);

    assert.deepInclude(expanded[7], {
      id: slotId,
      recurrenceId,
      startInstant: "2026-03-08T10:30:00Z",
      endInstant: "2026-03-08T11:30:00Z",
      overridden: true,
    });
    assert.equal(expanded[7]?.event.title, "Moved");
    assert.deepEqual(expanded.toSpliced(7, 1), unaffected);
    assert.deepEqual(Result.getOrThrow(expand(series, [cancelled.override], range)), unaffected);
  });

  it("prefers the exact post-gap slot when two starts resolve to the same instant", () => {
    const series = master(
      map({
        id: "hourly",
        start: timed("2026-03-08T01:30:00-08:00", la),
        end: timed("2026-03-08T01:40:00-08:00", la),
        recurrence: ["RRULE:FREQ=HOURLY;COUNT=4"],
      }),
    );

    const moved = instance(
      map({
        id: "hourly_3",
        recurringEventId: "hourly",
        originalStartTime: timed("2026-03-08T03:30:00-07:00", la),
        start: timed("2026-03-08T03:45:00-07:00", la),
        end: timed("2026-03-08T03:55:00-07:00", la),
      }),
    );

    const range = { from: "2026-03-08T09:00:00Z", to: "2026-03-08T12:00:00Z", timeZone: la };
    const slots = Result.getOrThrow(expand(series, [], range));
    const expanded = Result.getOrThrow(expand(series, [moved.override], range));
    const exactId = JSON.stringify(["hourly", "instant:2026-03-08T10:30:00Z"]);

    const gapId = JSON.stringify([
      "hourly",
      "instant:2026-03-08T10:30:00Z:gap:2026-03-08T02:30:00",
    ]);

    assert.deepInclude(
      slots.find(({ id }) => id === exactId),
      {
        recurrenceId: zoned("2026-03-08T03:30:00", la),
        startInstant: "2026-03-08T10:30:00Z",
      },
    );
    assert.deepInclude(
      slots.find(({ id }) => id === gapId),
      {
        recurrenceId: zoned("2026-03-08T02:30:00", la),
        startInstant: "2026-03-08T10:30:00Z",
      },
    );
    assert.deepInclude(
      expanded.find(({ id }) => id === exactId),
      {
        recurrenceId: zoned("2026-03-08T03:30:00", la),
        startInstant: "2026-03-08T10:45:00Z",
        overridden: true,
      },
    );
    assert.deepEqual(
      expanded.filter(({ id }) => id !== exactId),
      slots.filter(({ id }) => id !== exactId),
    );
    assert.lengthOf(expanded, 4);
  });

  it.for([
    {
      time: timed("2026-03-08T04:00:00-07:00", la),
      expected: zoned("2026-03-08T04:00:00", la),
    },
    {
      time: timed("2026-11-01T01:30:00-07:00", la),
      expected: zoned("2026-11-01T01:30:00", la),
    },
    { time: timed("2026-11-01T01:30:00-08:00", la), expected: utc("2026-11-01T09:30:00Z") },
    { time: allDay("2026-03-08"), expected: date("2026-03-08") },
  ])(
    "preserves the original start representation outside the gap projection ($expected.value)",
    ({ time, expected }) => {
      const cancelled = instance(
        map({
          id: "series_instance",
          recurringEventId: "series",
          originalStartTime: time,
          status: "cancelled",
        }),
      );

      assert.deepEqual(cancelled.override.recurrenceId, expected);
    },
  );

  it("lines up instance overrides with expanded slots in any zone", () => {
    const zones = ["America/Los_Angeles", "Europe/Berlin", "Pacific/Auckland", "UTC"];

    fc.assert(
      fc.property(
        fc.constantFrom(...zones),
        fc.integer({ min: 0, max: 364 }),
        fc.integer({ min: 0, max: 23 }),
        fc.integer({ min: 0, max: 9 }),
        (zone, day, hour, index) => {
          const start = Temporal.PlainDate.from("2026-01-01")
            .add({ days: day })
            .toPlainDateTime({ hour, minute: 0 })
            .toZonedDateTime(zone);

          const series = master(
            mapGoogleEvent(
              decode({
                id: "series",
                summary: "Weekly",
                start: timed(start.toString({ timeZoneName: "never" }), zone),
                end: timed(start.add({ hours: 1 }).toString({ timeZoneName: "never" }), zone),
                recurrence: ["RRULE:FREQ=WEEKLY;COUNT=10"],
              }),
              { calendarId: "family", timeZone: zone },
            ),
          );

          const range = {
            from: start.toInstant().subtract({ hours: 1 }),
            to: start.add({ weeks: 11 }).toInstant(),
            timeZone: zone,
          };

          const slots = Result.getOrThrow(expand(series, [], range));
          const slot = slots[index];

          assert.lengthOf(slots, 10);

          if (slot === undefined || !("startInstant" in slot)) {
            throw new Error(`Expected a timed occurrence at index ${index}`);
          }

          const original = Temporal.Instant.from(slot.startInstant).toZonedDateTimeISO(zone);
          const startMoved = original.add({ minutes: 30 });
          const endMoved = original.add({ minutes: 90 });

          const moved = instance(
            mapGoogleEvent(
              decode({
                id: `series_${index}`,
                recurringEventId: "series",
                originalStartTime: timed(original.toString({ timeZoneName: "never" }), zone),
                summary: "Moved",
                start: timed(startMoved.toString({ timeZoneName: "never" }), zone),
                end: timed(endMoved.toString({ timeZoneName: "never" }), zone),
              }),
              { calendarId: "family", timeZone: zone },
            ),
          );

          const expanded = Result.getOrThrow(expand(series, [moved.override], range));

          assert.equal(recurrenceKey(moved.override.recurrenceId), recurrenceKey(slot.start));
          assert.deepInclude(expanded[index], {
            id: slot.id,
            recurrenceId: slot.recurrenceId,
            startInstant: startMoved.toInstant().toString(),
            endInstant: endMoved.toInstant().toString(),
            overridden: true,
          });
          assert.equal(expanded[index]?.event.title, "Moved");
          assert.deepEqual(expanded.toSpliced(index, 1), slots.toSpliced(index, 1));
        },
      ),
    );
  });
});
