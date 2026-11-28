import { readFileSync } from "node:fs";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { expand } from "../src/index.ts";
import { IcsError, parse, serialize } from "../src/ics.ts";
import { calendar, date, event, floating, utc, zoned } from "../src/testing.ts";

const fixtures = ["google", "icloud", "outlook"];

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}.ics`, import.meta.url), "utf8");
}

function feed(lines: ReadonlyArray<string>): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Synthetic//Calendar//EN",
    ...lines,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

describe("ICS interchange", () => {
  it.each(fixtures)("round-trips the synthetic %s export", (name) => {
    const model = Result.getOrThrow(parse(fixture(name)));
    const text = serialize(model);

    expect(Result.getOrThrow(parse(text))).toEqual(model);
    expect(text.replaceAll("\r\n", "")).not.toContain("\n");
  });

  it("parses grouped overrides, multiple RDATE and EXDATE values, and unknown extensions", () => {
    const model = Result.getOrThrow(parse(fixture("google")));
    const [master] = model.events;
    const [moved, cancelled] = model.overrides;

    expect(master?.title).toBe("Coffee, maps; plans");
    expect(master?.description).toBe("Bring a notebook\nMeet next to the garden.");
    expect(master?.rdates).toHaveLength(3);
    expect(master?.exdates).toHaveLength(3);
    expect(master?.extra?.properties).toContainEqual([
      "x-google-conference",
      { "x-vendor-id": "meeting,room" },
      "unknown",
      "https://example.invalid/join",
    ]);
    expect(master?.extra?.parameters).toContainEqual({
      name: "summary",
      index: 0,
      values: { language: "en" },
    });
    expect(master?.extra?.components?.[0]).toContain("X-ALARM-NOTE;X-COLOUR=blue:Bring a mug");
    expect(moved?.uid).toBe(master?.uid);
    expect(moved?.override.patch?.title).toBe("Rescheduled coffee");
    expect(cancelled?.override.cancelled).toBe(true);

    if (master === undefined) throw new Error("Expected a master in the fixture");

    const instances = Result.getOrThrow(
      expand(
        master,
        model.overrides.map((member) => member.override),
        {
          from: "2026-03-11T00:00Z",
          to: "2026-03-12T00:00Z",
          timeZone: "America/Los_Angeles",
        },
      ),
    );

    expect(instances[0]?.start.value).toBe("2026-03-11T11:00:00");
    expect(instances[0]?.recurrenceId.value).toBe("2026-03-07T09:30:00");
  });

  it("reads DATE and floating values and retains an orphan override as a standalone event", () => {
    const model = Result.getOrThrow(parse(fixture("icloud")));
    const [allDay, workshop, orphan] = model.events;

    expect(allDay?.start).toEqual(date("2026-03-28"));
    expect(allDay?.end).toEqual(date("2026-03-30"));
    expect(workshop?.start).toEqual(floating("2026-03-29T15:00:00"));
    expect(workshop?.duration).toBe("PT1H30M");
    expect(orphan?.extra?.properties?.[0]?.[0]).toBe("recurrence-id");
    expect(model.overrides).toEqual([]);
    expect(model.calendars[0]?.extra?.components?.[1]).toContain("BEGIN:VTODO");
  });

  it("maps common Windows TZIDs and emits definitions for referenced IANA TZIDs", () => {
    const model = Result.getOrThrow(parse(fixture("outlook")));
    expect(model.events[0]?.start).toEqual(zoned("2026-10-30T01:30:00", "America/Los_Angeles"));
    expect(model.calendars[0]?.timeZone).toBe("America/Los_Angeles");

    const serialized = serialize(model);

    expect(serialized).toContain("TZID:Pacific Standard Time");
    expect(serialized).toContain("TZID:America/Los_Angeles");
    expect(serialized).toContain("DTSTART;TZID=America/Los_Angeles:20261030T013000");
  });

  it("uses IANA TZIDs without definitions and falls back to a custom definition, then UTC", () => {
    const text = feed([
      "BEGIN:VTIMEZONE",
      "TZID:Workshop Time",
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      "TZOFFSETFROM:+0415",
      "TZOFFSETTO:+0415",
      "END:STANDARD",
      "END:VTIMEZONE",
      "BEGIN:VEVENT",
      "UID:iana",
      "DTSTART;TZID=Australia/Sydney:20260901T120000",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:custom",
      'DTSTART;TZID="Workshop Time":20260901T120000',
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:unknown",
      "DTSTART;TZID=Missing/Zone:20260901T120000",
      "END:VEVENT",
    ]);

    const model = Result.getOrThrow(parse(text));

    expect(model.events.map(({ start }) => start)).toEqual([
      zoned("2026-09-01T12:00:00", "Australia/Sydney"),
      utc("2026-09-01T07:45:00Z"),
      utc("2026-09-01T12:00:00Z"),
    ]);
    expect(Result.getOrThrow(parse(serialize(model)))).toEqual(model);
  });

  it("imports RDATE periods with explicit ends and durations", () => {
    const text = feed([
      "X-WR-CALNAME:Tea\\, coffee\\; snacks",
      "BEGIN:VEVENT",
      "UID:periods",
      "DTSTART:20260901T090000Z",
      'RRULE;X-RULE-SOURCE="https://example.invalid":FREQ=DAILY;COUNT=2',
      "DURATION:PT1H",
      "RDATE;VALUE=PERIOD:20260902T090000Z/20260902T120000Z,20260904T090000Z/PT2H",
      "END:VEVENT",
    ]);

    const model = Result.getOrThrow(parse(text));
    const [series] = model.events;

    if (series === undefined) throw new Error("Expected a series");

    const instances = Result.getOrThrow(
      expand(series, [], { from: "2026-09-01T00:00Z", to: "2026-09-05T00:00Z", timeZone: "UTC" }),
    );

    expect(model.calendars[0]?.name).toBe("Tea, coffee; snacks");
    expect(series.extra?.parameters).toContainEqual({
      name: "rrule",
      index: 0,
      values: { "x-rule-source": "https://example.invalid" },
    });
    expect(instances.map(({ end }) => end.value)).toEqual([
      "2026-09-01T10:00:00Z",
      "2026-09-02T12:00:00Z",
      "2026-09-04T11:00:00Z",
    ]);
    expect(Result.getOrThrow(parse(serialize(model)))).toEqual(model);
  });

  it("folds by UTF-8 bytes without splitting characters or altering escaped text", () => {
    const title = "🧊飯\u00e9".repeat(61);
    const description = "Trees, flowers; grasses.\nBring a pencil.";

    const text = serialize({
      calendars: [calendar()],
      events: [event({ title, description })],
      overrides: [],
    });

    expect(text).toContain("\r\n ");
    expect(text.split("\r\n").every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
    expect(Result.getOrThrow(parse(text)).events[0]).toMatchObject({ title, description });
  });

  it("scopes identical UIDs and custom zone definitions to each VCALENDAR", () => {
    const one = feed([
      "X-CALENDAR-ID:first",
      "BEGIN:VEVENT",
      "UID:shared",
      "DTSTART:20260901T120000Z",
      "END:VEVENT",
    ]);

    const two = feed([
      "X-CALENDAR-ID:second",
      "BEGIN:VEVENT",
      "UID:shared",
      "DTSTART:20260901T130000Z",
      "END:VEVENT",
    ]);

    const model = Result.getOrThrow(parse(one + two));

    expect(model.events.map(({ calendarId }) => calendarId)).toEqual(["first", "second"]);
    expect(Result.getOrThrow(parse(serialize(model)))).toEqual(model);
  });

  it.each(["not a content line", "RRULE:FREQ=INVALID", "RRULE:FREQ=DAILY;COUNT=0"])(
    "returns an IcsError for %s",
    (line) => {
      const text = feed([
        "BEGIN:VEVENT",
        "UID:invalid",
        "DTSTART:20260101T090000Z",
        line,
        "END:VEVENT",
      ]);

      expect(parse(text)).toMatchObject({ failure: expect.any(IcsError) });
    },
  );

  it("returns typed parse errors for malformed components and invalid time fields", () => {
    expect(Result.isFailure(parse("BEGIN:VTODO\r\nEND:VTODO\r\n"))).toBe(true);
    expect(
      Result.isFailure(
        parse(feed(["BEGIN:VEVENT", "UID:invalid", "DTSTART:20260230T140000Z", "END:VEVENT"])),
      ),
    ).toBe(true);
  });
});
