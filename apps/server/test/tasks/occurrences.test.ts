import { assert, describe, it } from "@effect/vitest";
import { DateValue, ZonedValue } from "@fridgedoor/calendar/model";
import {
  AfterCompletionSchedule,
  OnceSchedule,
  RepeatingSchedule,
  Task,
  type TaskDetails,
} from "@fridgedoor/domain/tasks";
import { Predicate, Result } from "effect";
import {
  compareOccurrences,
  occurrenceRange,
  planTaskOccurrences,
  validCompletionKey,
  type CompletionRow,
} from "../../src/tasks/occurrences.ts";

const task = (details: Partial<TaskDetails> = {}) =>
  Task.make({
    id: "tidy",
    version: "initial",
    title: "Tidy the entryway",
    schedule: OnceSchedule.make({}),
    assignees: [],
    completion: "each",
    position: 0,
    partsOfDay: [],
    ...details,
  });

const range = (day: string, timeZone = "UTC") => {
  const start = Temporal.PlainDate.from(day);
  const from = start.toZonedDateTime(timeZone).toInstant().toString();
  const to = start.add({ days: 1 }).toZonedDateTime(timeZone).toInstant().toString();

  return Result.getOrThrow(occurrenceRange(from, to, timeZone));
};

const done = (key: string, at: string, localDay = at.slice(0, 10)): CompletionRow => ({
  occurrence_key: key,
  part_of_day: "",
  slot: "",
  completed_by: "ada",
  status: "done",
  at,
  local_day: localDay,
  cycle_finished: 0,
});

const occurrences = (
  definition: Task,
  query: ReturnType<typeof range>,
  now: string,
  rows: ReadonlyArray<CompletionRow> = [],
  members?: ReadonlyArray<string>,
) =>
  Result.getOrThrow(
    planTaskOccurrences(definition, query, Temporal.Instant.from(now), members),
  ).project(rows);

describe("task occurrences", () => {
  it("separates today's unfinished and just finished slots from unrelated and undated work", () => {
    const now = "2026-01-08T13:00:00Z";
    const calendar = (day: string) => ({ ...range(day), projection: "calendar" as const });
    const slots = { completion: "each", assignees: ["ada", "sam", "max"] } as const;
    const day = "2026-01-05";

    for (const schedule of [
      OnceSchedule.make({ due: DateValue.make({ value: day }) }),
      AfterCompletionSchedule.make({ start: day, everyDays: 7 }),
    ]) {
      const definition = task({ ...slots, schedule });
      const key = Predicate.isTagged(schedule, "Once") ? "once" : day;

      const rows = [
        { ...done(key, "2026-01-07T12:00Z"), slot: "ada" },
        { ...done(key, now), slot: "sam", completed_by: "sam" },
      ];

      const today = calendar("2026-01-08");
      const [carry] = occurrences(definition, today, now, rows);
      assert.equal(carry?.day, day);
      assert.deepEqual(
        carry?.slots.map((slot) => [slot.memberId, slot.status]),
        [
          ["sam", "done"],
          ["max", "late"],
        ],
      );
      assert.deepEqual(occurrences(definition, today, now, rows, ["ada"]), []);

      for (const other of ["2026-01-04", "2026-01-07", "2026-01-09"])
        assert.deepEqual(occurrences(definition, calendar(other), now, rows), []);
      const scheduled = occurrences(definition, calendar(day), now, rows);
      assert.lengthOf(scheduled, 1);
      assert.lengthOf(scheduled[0]?.slots ?? [], 3);
      assert.deepEqual(
        occurrences(definition, { ...today, from: calendar(day).from }, now, rows),
        scheduled,
      );
    }

    assert.deepEqual(
      occurrences(task({ partsOfDay: ["morning"] }), calendar("2026-01-08"), now),
      [],
    );
  });

  it("never invents open slots when assignees or day parts change after a cycle closes", () => {
    const start = "2026-01-05";
    const query = { ...range(start), projection: "calendar" as const };
    const now = "2026-01-07T10:00Z";
    const closed = { ...done(start, now), slot: "ada", cycle_finished: 1 };
    const schedule = AfterCompletionSchedule.make({ start, everyDays: 7 });
    const added = task({ schedule, assignees: ["ada", "sam"] });
    const [row] = occurrences(added, query, now, [closed]);

    assert.deepEqual(
      row?.slots.map((slot) => slot.memberId),
      ["ada"],
    );
    assert.deepEqual(occurrences(added, query, now, [closed], ["sam"]), []);
    assert.deepEqual(occurrences(task({ schedule, assignees: ["sam"] }), query, now, [closed]), []);
    assert.deepEqual(
      occurrences(task({ schedule, assignees: ["ada"], partsOfDay: ["evening"] }), query, now, [
        closed,
      ]),
      [],
    );
  });

  it("uses local midnight bounds across DST for timed recurring chores with day parts", () => {
    const zone = "America/New_York";
    const now = "2026-03-10T15:00Z";

    const schedule = RepeatingSchedule.make({
      start: ZonedValue.make({ value: "2026-03-08T04:30:00", timeZone: "UTC" }),
      rrule: { freq: "DAILY", count: 2 },
    });

    const series = task({ schedule, partsOfDay: ["evening"] });

    const on = (day: string) =>
      occurrences(series, { ...range(day, zone), projection: "calendar" as const }, now);

    assert.deepEqual(
      on("2026-03-07").map((row) => [row.day, row.partOfDay, row.slots[0]?.status]),
      [["2026-03-07", "evening", "missed"]],
    );
    assert.deepEqual(on("2026-03-08"), []);
    assert.equal(on("2026-03-09")[0]?.dueInstant, "2026-03-09T04:30:00Z");
    assert.deepEqual(on("2026-03-10"), []);
  });

  it("carries anytime tasks as shared slots until finished and shows the completion in its own range", () => {
    const anytime = task();
    const now = "2026-01-08T13:00:00Z";
    const completion = done("once", now);
    const earlier = range("2026-01-07");
    const completed = range("2026-01-08");

    const pending = occurrences(anytime, earlier, now);
    assert.deepEqual(
      pending.map(({ day, due, completion }) => [day, due, completion]),
      [["2026-01-08", null, "any"]],
    );
    assert.deepEqual(pending[0]?.slots, [
      { memberId: null, status: "pending", at: null, completedBy: null },
    ]);
    assert.deepEqual(occurrences(anytime, earlier, now, [completion]), []);
    assert.deepEqual(occurrences(anytime, completed, now, [completion])[0]?.slots, [
      { memberId: null, status: "done", at: now, completedBy: "ada" },
    ]);
  });

  it("carries timed one-offs after their due instant and holds all-day tasks open until midnight", () => {
    const timed = task({
      schedule: OnceSchedule.make({
        due: ZonedValue.make({ value: "2026-01-07T12:00:00", timeZone: "UTC" }),
      }),
    });

    const allDay = task({
      schedule: OnceSchedule.make({ due: DateValue.make({ value: "2026-01-07" }) }),
    });

    const dueDay = range("2026-01-07");
    const tomorrow = range("2026-01-08");

    assert.deepEqual(occurrences(timed, range("2026-01-06"), "2026-01-06T13:00:00Z"), []);
    assert.equal(
      occurrences(timed, dueDay, "2026-01-07T11:00:00Z")[0]?.slots[0]?.status,
      "pending",
    );
    assert.equal(occurrences(timed, tomorrow, "2026-01-08T12:00:00Z")[0]?.slots[0]?.status, "late");
    assert.equal(
      occurrences(allDay, dueDay, "2026-01-07T23:00:00Z")[0]?.slots[0]?.status,
      "pending",
    );
    assert.equal(
      occurrences(allDay, tomorrow, "2026-01-08T00:00:00Z")[0]?.slots[0]?.status,
      "late",
    );
  });

  it("carries overdue one-off and after-completion day parts as late", () => {
    const due = "2026-01-07";

    const schedules = [
      OnceSchedule.make({ due: DateValue.make({ value: due }) }),
      AfterCompletionSchedule.make({ start: due, everyDays: 2 }),
    ];

    const query = range("2026-01-08");

    for (const schedule of schedules) {
      const definition = task({ schedule, partsOfDay: ["morning", "evening"] });

      assert.deepEqual(
        occurrences(definition, query, "2026-01-08T00:00:00Z").map((item) => [
          item.day,
          item.partOfDay,
          item.slots[0]?.status,
        ]),
        [
          [due, "morning", "late"],
          [due, "evening", "late"],
        ],
      );
    }
  });

  it("uses visible slots for one-off carry-over and completion history", () => {
    const day = "2026-01-01";
    const now = "2026-01-02T12:00:00Z";

    const definition = task({
      schedule: OnceSchedule.make({ due: DateValue.make({ value: day }) }),
      assignees: ["ada", "bea"],
    });

    const ada = { ...done("once", "2026-01-01T12:00:00Z"), slot: "ada" };
    const bea = { ...done("once", now), slot: "bea", completed_by: "bea" };
    const query = range("2026-01-02");

    assert.deepEqual(occurrences(definition, query, now, [ada], ["ada"]), []);
    assert.equal(occurrences(definition, query, now, [ada], ["bea"])[0]?.slots[0]?.status, "late");
    assert.deepEqual(occurrences(definition, query, now, [ada, bea], ["ada"]), []);
    assert.equal(
      occurrences(definition, query, now, [ada, bea], ["bea"])[0]?.slots[0]?.status,
      "done",
    );
  });

  it("includes non-repeating day parts only after their local start boundary", () => {
    const due = "2026-01-05";
    const zone = "America/Los_Angeles";
    const start = "2026-01-06T02:00:00Z";

    const schedules = [
      OnceSchedule.make({ due: DateValue.make({ value: due }) }),
      AfterCompletionSchedule.make({ start: due, everyDays: 2 }),
    ];

    const localMorning = Result.getOrThrow(
      occurrenceRange("2026-01-05T16:00:00Z", "2026-01-05T17:00:00Z", zone),
    );

    const beforeStart = Result.getOrThrow(occurrenceRange("2026-01-06T01:00:00Z", start, zone));
    const duringPart = Result.getOrThrow(occurrenceRange(start, "2026-01-06T03:00:00Z", zone));

    for (const schedule of schedules) {
      const definition = task({ schedule, partsOfDay: ["evening"] });

      assert.deepEqual(occurrences(definition, localMorning, start), []);
      assert.deepEqual(occurrences(definition, beforeStart, start), []);
      assert.equal(occurrences(definition, duringPart, start)[0]?.partOfDay, "evening");
    }
  });

  it("advances from the local day of completion and restores the prior cycle on undo", () => {
    const relative = task({
      schedule: AfterCompletionSchedule.make({ start: "2026-01-03", everyDays: 2 }),
    });

    const zone = "America/Los_Angeles";
    const now = "2026-01-06T02:00:00Z";
    const today = range("2026-01-05", zone);
    const next = range("2026-01-07", zone);
    const completion = done("2026-01-03", now, "2026-01-05");

    assert.deepEqual(occurrences(relative, range("2026-01-02", zone), now), []);
    assert.deepEqual(
      occurrences(relative, today, now).map((item) => [item.occurrenceKey, item.slots[0]?.status]),
      [["2026-01-03", "late"]],
    );
    assert.equal(occurrences(relative, today, now, [completion])[0]?.slots[0]?.status, "done");
    assert.deepEqual(
      occurrences(relative, next, now, [completion]).map((item) => [
        item.occurrenceKey,
        item.slots[0]?.status,
      ]),
      [["2026-01-07", "pending"]],
    );
    assert.equal(
      occurrences(relative, next, "2026-01-08T08:00:00Z", [completion])[0]?.slots[0]?.status,
      "late",
    );
    assert.equal(occurrences(relative, next, now)[0]?.occurrenceKey, "2026-01-03");
  });

  it("advances a completion-relative cycle after every assigned slot is finished", () => {
    const relative = task({
      assignees: ["ada", "bea"],
      schedule: AfterCompletionSchedule.make({ start: "2026-01-03", everyDays: 2 }),
    });

    const now = "2026-01-04T15:00:00Z";
    const ada = { ...done("2026-01-03", "2026-01-03T15:00:00Z"), slot: "ada" };

    const bea = {
      ...done("2026-01-03", now),
      slot: "bea",
      completed_by: "bea",
      status: "skipped",
    } as const;

    const query = range("2026-01-06");
    const allSkipped = [{ ...ada, status: "skipped" as const }, bea];

    assert.equal(occurrences(relative, query, now, [ada])[0]?.occurrenceKey, "2026-01-03");
    assert.deepEqual(occurrences(relative, query, now, [ada], ["ada"]), []);
    assert.equal(occurrences(relative, query, now, [ada], ["bea"])[0]?.occurrenceKey, "2026-01-03");
    assert.equal(occurrences(relative, query, now, [ada, bea])[0]?.occurrenceKey, "2026-01-06");
    assert.equal(
      occurrences(relative, query, now, [ada, bea], ["ada"])[0]?.occurrenceKey,
      "2026-01-06",
    );
    assert.equal(occurrences(relative, query, now, allSkipped)[0]?.occurrenceKey, "2026-01-06");

    const early = { ...done("2026-01-10", now), status: "skipped" as const };

    const postponed = task({
      schedule: AfterCompletionSchedule.make({ start: "2026-01-10", everyDays: 2 }),
    });

    assert.equal(
      occurrences(postponed, range("2026-01-11"), now, [early])[0]?.occurrenceKey,
      "2026-01-11",
    );
  });

  it("orders fractional due instants chronologically and puts undated tasks last", () => {
    const [occurrence] = occurrences(task(), range("2026-01-08"), "2026-01-08T00:00:00Z");
    assert.isDefined(occurrence);

    const items = [null, "2026-01-08T05:00:00.1Z", "2026-01-08T05:00:00Z"].map((dueInstant) => ({
      occurrence: { ...occurrence, dueInstant },
      position: 0,
    }));

    assert.deepEqual(
      items.sort(compareOccurrences).map((item) => item.occurrence.dueInstant),
      ["2026-01-08T05:00:00Z", "2026-01-08T05:00:00.1Z", null],
    );
  });

  it("keeps recurring wall time across DST and validates keys against excluded and real starts", () => {
    const zone = "America/New_York";

    const series = task({
      schedule: RepeatingSchedule.make({
        start: ZonedValue.make({ value: "2026-03-07T08:00:00", timeZone: zone }),
        rrule: { freq: "DAILY", count: 3 },
        exdates: [ZonedValue.make({ value: "2026-03-09T08:00:00", timeZone: zone })],
      }),
    });

    const now = "2026-03-08T12:01:00Z";
    const before = occurrences(series, range("2026-03-07", zone), now);
    const after = occurrences(series, range("2026-03-08", zone), now);

    assert.deepEqual(
      before.map((item) => [item.dueInstant, item.slots[0]?.status]),
      [["2026-03-07T13:00:00Z", "missed"]],
    );
    assert.deepEqual(
      after.map((item) => [item.dueInstant, item.slots[0]?.status]),
      [["2026-03-08T12:00:00Z", "late"]],
    );
    assert.deepEqual(occurrences(series, range("2026-03-09", zone), now), []);
    assert.isTrue(
      Result.getOrThrow(validCompletionKey(series, "instant:2026-03-08T12:00:00Z", [], zone)),
    );
    assert.isFalse(
      Result.getOrThrow(validCompletionKey(series, "instant:2026-03-09T12:00:00Z", [], zone)),
    );
  });

  it("uses part ends and local midnight for status and preserves distinct personal slots", () => {
    const zone = "America/New_York";

    const schedule = RepeatingSchedule.make({
      start: DateValue.make({ value: "2026-03-08" }),
      rrule: { freq: "DAILY", count: 1 },
    });

    const routine = task({
      schedule,
      partsOfDay: ["morning", "afternoon", "evening"],
      assignees: ["ada", "bea"],
    });

    const allDay = task({ schedule, assignees: ["ada", "bea"], completion: "any" });
    const query = range("2026-03-08", zone);
    const noon = "2026-03-08T16:00:00Z";
    const dayEnd = "2026-03-09T04:00:00Z";
    const items = occurrences(routine, query, noon);

    assert.deepEqual(
      items.map((item) => item.slots.map((slot) => [slot.memberId, slot.status])),
      [
        [
          ["ada", "late"],
          ["bea", "late"],
        ],
        [
          ["ada", "pending"],
          ["bea", "pending"],
        ],
        [
          ["ada", "pending"],
          ["bea", "pending"],
        ],
      ],
    );
    assert.equal(new Set(items.map((item) => item.id)).size, 3);
    assert.deepEqual(
      occurrences(routine, query, dayEnd).map((item) => item.slots[0]?.status),
      ["missed", "missed", "missed"],
    );
    assert.deepEqual(occurrences(allDay, query, noon)[0]?.slots, [
      { memberId: null, status: "pending", at: null, completedBy: null },
    ]);
    assert.equal(occurrences(allDay, query, dayEnd)[0]?.slots[0]?.status, "missed");
    assert.deepEqual(occurrences(routine, range("2026-03-09", zone), dayEnd), []);
  });
});
