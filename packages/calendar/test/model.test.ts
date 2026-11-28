import { spawnSync } from "node:child_process";
import { Result, Schema } from "effect";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Event, RRule, TimeValue, formatRRule, parseRRule } from "../src/index.ts";
import { date, event, floating, utc } from "../src/testing.ts";

describe("calendar model", () => {
  it("can load the public model in a runtime without Temporal", () => {
    const model = new URL("../src/index.ts", import.meta.url);
    const ics = new URL("../src/ics.ts", import.meta.url);

    const child = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        `delete globalThis.Temporal;
      const { DateValue, Event } = await import(${JSON.stringify(model.href)});
      Event.make({ uid: "e", calendarId: "c", title: "Title", start: DateValue.make({ value: "2026-01-01" }) });
      await import(${JSON.stringify(ics.href)});`,
      ],
      { encoding: "utf8" },
    );

    expect(child.stderr).toBe("");
    expect(child.status).toBe(0);
  });

  it("validates date, time and zone syntax and forbids both an end and duration", () => {
    const isTimeValue = Schema.is(TimeValue);
    const isEvent = Schema.is(Event);

    expect(isTimeValue({ ...date("2024-02-29"), value: "2026-02-29" })).toBe(false);
    expect(isTimeValue({ ...floating("2026-02-28T12:00:00"), value: "2026-02-28T24:00:00" })).toBe(
      false,
    );
    expect(
      isTimeValue({ ...utc("2026-02-28T12:00:00Z"), value: "2026-02-28T12:00:00+02:00" }),
    ).toBe(false);
    expect(isEvent({ ...event(), duration: "PT30M", end: utc("2026-01-01T10:00:00Z") })).toBe(
      false,
    );
    expect(isEvent({ ...event(), start: date("2026-02-28"), duration: "PT30M" })).toBe(false);
  });

  it("round-trips the wire model as plain JSON", () => {
    const value = event({
      start: date("2026-01-01"),
      duration: "P2D",
      rrule: { freq: "WEEKLY", wkst: "SU" },
      provider: { etag: "opaque", source: "fixture", externalId: "event-01" },
      extra: { components: ["BEGIN:VALARM\r\nEND:VALARM"] },
    });

    const wire = JSON.parse(JSON.stringify(Schema.encodeSync(Event)(value)));

    expect(Schema.decodeUnknownSync(Event)(wire)).toEqual(value);
  });
});

describe("RRULE text", () => {
  it.each([
    "FREQ=DAILY;INTERVAL=2;COUNT=6;BYHOUR=4,16;BYMINUTE=10,45;BYSECOND=15",
    "FREQ=MONTHLY;UNTIL=20261224;BYDAY=1MO,-1FR;BYMONTHDAY=1,-1;BYSETPOS=-1",
    "FREQ=YEARLY;WKST=SU;BYWEEKNO=2,-1;BYDAY=WE;BYMONTH=1,12",
    "FREQ=YEARLY;UNTIL=20261224T143000Z;BYYEARDAY=34,200,-1",
    "FREQ=DAILY;UNTIL=20261224T143000",
  ])("round-trips %s", (text) => {
    const rule = Result.getOrThrow(parseRRule(text));

    expect(Result.getOrThrow(parseRRule(formatRRule(rule)))).toEqual(rule);
  });

  it.each([
    "FREQ=SOMETIME",
    "FREQ=DAILY;COUNT=0",
    "FREQ=DAILY;INTERVAL=1.5",
    "FREQ=DAILY;COUNT=3;UNTIL=20261224",
    "FREQ=DAILY;BYSECOND=61",
    "FREQ=DAILY;UNTIL=20260230",
    "FREQ=WEEKLY;BYDAY=1TH",
    "FREQ=WEEKLY;COUNT=3;COUNT=4",
    "FREQ=DAILY;BYSETPOS=1",
    "FREQ=DAILY;X-NOT-AN-RRULE-PART=1",
  ])("rejects %s", (text) => {
    expect(Result.isFailure(parseRRule(text))).toBe(true);
  });

  it("round-trips generated structured rules", () => {
    const frequency = fc.constantFrom(...RRule.fields.freq.literals);
    const weekday = fc.constantFrom("MO", "TU", "WE", "TH", "FR", "SA", "SU");
    const positive = fc.integer({ min: 1, max: 100_000 });
    const signed = fc.integer({ min: 1, max: 53 }).chain((n) => fc.constantFrom(n, -n));
    const hours = fc.uniqueArray(fc.integer({ min: 0, max: 23 }), { minLength: 1, maxLength: 4 });
    const minutes = fc.uniqueArray(fc.integer({ min: 0, max: 59 }), { minLength: 1, maxLength: 4 });

    const rules = fc.oneof(
      fc.record(
        {
          freq: frequency,
          interval: positive,
          count: positive,
          wkst: weekday,
          byHour: hours,
          byMinute: minutes,
        },
        { requiredKeys: ["freq"] },
      ),
      fc.record(
        {
          freq: fc.constant("MONTHLY"),
          until: fc.constantFrom(
            date("2030-12-31"),
            utc("2030-12-31T23:59:00Z"),
            floating("2030-12-31T23:59:00"),
          ),
          byDay: fc.array(fc.record({ day: weekday, ordinal: signed }, { requiredKeys: ["day"] }), {
            minLength: 1,
            maxLength: 4,
          }),
          bySetPos: fc.array(signed, { minLength: 1, maxLength: 4 }),
        },
        { requiredKeys: ["freq", "byDay"] },
      ),
    );

    fc.assert(
      fc.property(rules, (rule) => {
        expect(Result.getOrThrow(parseRRule(formatRRule(rule)))).toEqual(rule);
      }),
    );
  });
});
