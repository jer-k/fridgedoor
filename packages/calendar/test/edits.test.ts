import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  InvalidRecurrenceId,
  cancelOccurrence,
  editAll,
  editFollowing,
  editOccurrence,
  expand,
} from "../src/index.ts";
import type { Override } from "../src/index.ts";
import { date, event, floating, utc, zoned } from "../src/testing.ts";

const options = { timeZone: "America/Los_Angeles" };

const range = { from: "2026-01-01T00:00Z", to: "2026-02-01T00:00Z", ...options };

const series = event({
  start: utc("2026-01-01T09:00:00Z"),
  end: utc("2026-01-01T10:00:00Z"),
  sequence: 4,
  rrule: { freq: "DAILY", count: 6 },
});

const second = utc("2026-01-02T09:00:00Z");

const third = utc("2026-01-03T09:00:00Z");

const fourth = utc("2026-01-04T09:00:00Z");

describe("series edits", () => {
  it("edits one occurrence, keeping its ID and its original duration when moved", () => {
    const after = Result.getOrThrow(
      editOccurrence(
        series,
        [],
        second,
        {
          title: "Moved meeting",
          start: utc("2026-01-10T15:00:00Z"),
        },
        options,
      ),
    );

    const before = Result.getOrThrow(expand(series, [], range)).find(
      (occurrence) => occurrence.recurrenceId.value === second.value,
    );

    const edited = Result.getOrThrow(expand(after.event, after.overrides, range)).find(
      ({ overridden }) => overridden,
    );

    expect(edited).toMatchObject({
      id: before?.id,
      recurrenceId: second,
      end: utc("2026-01-10T16:00:00Z"),
    });
    expect(edited?.event.title).toBe("Moved meeting");
    expect(after.event).toBe(series);

    const shortened = Result.getOrThrow(
      editOccurrence(after.event, after.overrides, second, { duration: "PT15M" }, options),
    );

    const updated = Result.getOrThrow(expand(shortened.event, shortened.overrides, range)).find(
      ({ overridden }) => overridden,
    );

    expect(updated?.end).toEqual(utc("2026-01-10T15:15:00Z"));
  });

  it("cancels an occurrence without changing other starts", () => {
    const result = Result.getOrThrow(cancelOccurrence(series, [], third, options));
    const remaining = Result.getOrThrow(expand(result.event, result.overrides, range));

    expect(remaining).toHaveLength(5);
    expect(remaining.some(({ recurrenceId }) => recurrenceId.value === third.value)).toBe(false);
  });

  it("splits COUNT using raw rule slots, including EXDATEs, and moves later exceptions", () => {
    const original = {
      ...series,
      exdates: [second, utc("2026-01-05T09:00:00Z")],
      rdates: [utc("2026-01-09T09:00:00Z")],
    };

    const overrides: Override[] = [
      { recurrenceId: third, cancelled: false, patch: { title: "Before" } },
      { recurrenceId: utc("2026-01-06T09:00:00Z"), cancelled: false, patch: { title: "After" } },
    ];

    const split = Result.getOrThrow(
      editFollowing(
        original,
        overrides,
        fourth,
        {
          start: utc("2026-01-04T11:00:00Z"),
        },
        { ...options, newUid: "following" },
      ),
    );

    const before = split.original;

    expect(before?.event.rrule).toEqual({ freq: "DAILY", until: third });
    expect(before?.event.exdates).toEqual([second]);
    expect(before?.overrides).toEqual([overrides[0]]);
    expect(split.following.event).toMatchObject({
      uid: "following",
      sequence: 5,
      rrule: { freq: "DAILY", count: 3 },
      exdates: [utc("2026-01-05T11:00:00Z")],
      rdates: [utc("2026-01-09T11:00:00Z")],
    });
    expect(split.following.overrides[0]?.recurrenceId).toEqual(utc("2026-01-06T11:00:00Z"));

    const after = Result.getOrThrow(
      expand(split.following.event, split.following.overrides, range),
    );

    expect(after.map(({ start, end }) => [start.value, end.value])).toEqual([
      ["2026-01-04T11:00:00Z", "2026-01-04T12:00:00Z"],
      ["2026-01-06T11:00:00Z", "2026-01-06T12:00:00Z"],
      ["2026-01-09T11:00:00Z", "2026-01-09T12:00:00Z"],
    ]);
    expect(after[1]?.event.title).toBe("After");
  });

  it("bounds the old non-COUNT rule immediately before an all-day split", () => {
    const allDay = event({
      start: date("2026-01-01"),
      rrule: { freq: "DAILY", until: date("2026-01-06") },
    });

    const split = Result.getOrThrow(editFollowing(allDay, [], date("2026-01-03"), {}, options));

    expect(split.original?.event.rrule).toEqual({ freq: "DAILY", until: date("2026-01-02") });
    expect(split.following.event.rrule).toEqual(allDay.rrule);
    expect(split.following.event.uid).toBe(`${allDay.uid}_R20260103`);
  });

  it("keeps an old COUNT cutoff when splitting at a later RDATE", () => {
    const extra = utc("2026-01-15T09:00:00Z");

    const split = Result.getOrThrow(
      editFollowing({ ...series, rdates: [extra] }, [], extra, {}, options),
    );

    expect(split.original?.event.rrule).toEqual({
      freq: "DAILY",
      until: utc("2026-01-06T09:00:00Z"),
    });
    expect(split.following.event.rrule).toBeUndefined();
    expect(split.following.event.uid).toBe(`${series.uid}_R20260115T090000Z`);
  });

  it("edits all at the first occurrence, including the original UID", () => {
    const patch = { title: "New title" };
    const expected = Result.getOrThrow(editAll(series, [], patch, options));

    expect(Result.getOrThrow(editFollowing(series, [], series.start, patch, options))).toEqual({
      following: expected,
    });
    expect(expected.event).toMatchObject({ title: "New title", uid: series.uid, sequence: 5 });
  });

  it("re-keys matching overrides, drops nonmatching overrides, and can clear the rule", () => {
    const la = "America/Los_Angeles";

    const master = event({
      start: zoned("2026-03-06T08:00:00", la),
      rrule: { freq: "DAILY", count: 7 },
    });

    const overrides: Override[] = [
      { recurrenceId: utc("2026-03-08T15:00:00Z"), cancelled: false, patch: { title: "Retained" } },
      { recurrenceId: utc("2026-03-10T15:00:00Z"), cancelled: true },
    ];

    const edited = Result.getOrThrow(
      editAll(
        master,
        overrides,
        {
          start: zoned("2026-03-06T10:00:00", la),
          rrule: { freq: "DAILY", count: 5, interval: 2 },
        },
        { timeZone: la },
      ),
    );

    expect(edited.overrides.map(({ recurrenceId }) => recurrenceId.value)).toEqual([
      "2026-03-08T10:00:00",
      "2026-03-10T10:00:00",
    ]);

    const cleared = Result.getOrThrow(
      editAll(edited.event, edited.overrides, { rrule: null }, { timeZone: la }),
    );

    expect(cleared.event.rrule).toBeUndefined();
    expect(cleared.overrides).toEqual([]);
  });

  it.each([
    {
      start: zoned("2026-01-01T21:00:00", "Asia/Tokyo"),
      splitAt: utc("2026-01-02T12:00:00Z"),
      stamp: "20260102T120000Z",
    },
    {
      start: floating("2026-01-01T21:00:00"),
      splitAt: floating("2026-01-02T21:00:00"),
      stamp: "20260102T210000",
    },
  ])("builds the split UID from the original slot $stamp", ({ start, splitAt, stamp }) => {
    const master = event({ start, rrule: { freq: "DAILY", count: 3 } });
    const patch = { start: { ...start, value: "2026-01-10T19:30:00" } };

    const split = Result.getOrThrow(editFollowing(master, [], splitAt, patch, options));

    expect(split.following.event.uid).toBe(`${master.uid}_R${stamp}`);
    expect(
      Result.isFailure(
        editFollowing(master, [], splitAt, patch, { ...options, newUid: master.uid }),
      ),
    ).toBe(true);
  });

  it("drops exceptions that do not match either resulting series after a split", () => {
    const master = {
      ...series,
      rrule: { freq: "DAILY", count: 4, interval: 2 },
    } satisfies typeof series;

    const overrides: Override[] = [
      { recurrenceId: second, cancelled: false, patch: { title: "Orphan before split" } },
      { recurrenceId: third, cancelled: false, patch: { title: "Split slot" } },
      {
        recurrenceId: utc("2026-01-05T09:00:00Z"),
        cancelled: false,
        patch: { title: "Removed by edit" },
      },
    ];

    const split = Result.getOrThrow(
      editFollowing(master, overrides, third, { rrule: null }, options),
    );

    expect(split.original?.overrides).toEqual([]);
    expect(split.following.overrides).toEqual([overrides[1]]);
  });

  it("returns typed failures for invalid edit fields and rethrows defects", () => {
    expect(
      Result.isFailure(editOccurrence(series, [], second, { duration: "invalid" }, options)),
    ).toBe(true);
    expect(Result.isFailure(editAll(series, [], { duration: "invalid" }, options))).toBe(true);

    const defect = new TypeError("unexpected patch access");
    expect(() =>
      editOccurrence(
        series,
        [],
        second,
        {
          get duration(): string {
            throw defect;
          },
        },
        options,
      ),
    ).toThrow(defect);
  });

  it("returns a typed error for an ID outside the recurrence set", () => {
    const recurrenceId = utc("2026-01-07T09:00:00Z");
    const invalid = Result.fail(new InvalidRecurrenceId({ recurrenceId }));

    expect(editOccurrence(series, [], recurrenceId, {}, options)).toEqual(invalid);
    expect(cancelOccurrence(series, [], recurrenceId, options)).toEqual(invalid);
    expect(editFollowing(series, [], recurrenceId, {}, options)).toEqual(invalid);
  });
});
