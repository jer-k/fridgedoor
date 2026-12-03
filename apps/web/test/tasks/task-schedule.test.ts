import { expect, it } from "@effect/vitest";
import { DateValue, UtcValue, Weekday, ZonedValue } from "@fridgedoor/calendar/model";
import {
  AfterCompletionSchedule,
  OnceSchedule,
  PartOfDay,
  RepeatingSchedule,
} from "@fridgedoor/domain/tasks";
import { Result } from "effect";
import fc from "fast-check";
import {
  SchedulePreset,
  defaultSchedule,
  readSchedule,
  writeSchedule,
  type ScheduleDraft,
} from "../../src/tasks/task-schedule.ts";

const saturday = "2026-12-05";

const monday = "2026-12-07";

const zone = "America/Los_Angeles";

const draft = defaultSchedule(saturday, zone);

const savedSchedule = (
  draft: ScheduleDraft,
  original: Parameters<typeof writeSchedule>[1] = null,
) => Result.getOrThrow(writeSchedule(draft, original));

it("maps one-off dates, optional dates and zoned times", () => {
  expect(savedSchedule(draft, null)).toEqual({
    schedule: OnceSchedule.make({ due: DateValue.make({ value: saturday }) }),
    partsOfDay: [],
  });
  expect(savedSchedule({ ...draft, date: "", timing: "parts", parts: ["evening"] }, null)).toEqual({
    schedule: OnceSchedule.make({}),
    partsOfDay: ["evening"],
  });
  expect(savedSchedule({ ...draft, timing: "time", time: "08:30" }, null)).toEqual({
    schedule: OnceSchedule.make({
      due: ZonedValue.make({ value: `${saturday}T08:30:00`, timeZone: zone }),
    }),
    partsOfDay: [],
  });
});

it("aligns the first occurrence with the selected days", () => {
  const everyWeekday = savedSchedule({ ...draft, preset: "weekdays" }, null);
  expect(everyWeekday).toEqual({
    schedule: RepeatingSchedule.make({
      start: DateValue.make({ value: monday }),
      rrule: { freq: "WEEKLY", byDay: Weekday.literals.slice(0, 5).map((day) => ({ day })) },
    }),
    partsOfDay: [],
  });
  expect(savedSchedule({ ...draft, preset: "weekly", days: ["TU", "SU"] }, null)).toEqual({
    schedule: RepeatingSchedule.make({
      start: DateValue.make({ value: "2026-12-06" }),
      rrule: { freq: "WEEKLY", byDay: [{ day: "TU" }, { day: "SU" }] },
    }),
    partsOfDay: [],
  });
});

it("maps daily and completion-relative schedules", () => {
  expect(savedSchedule({ ...draft, preset: "daily" }, null)).toEqual({
    schedule: RepeatingSchedule.make({
      start: DateValue.make({ value: saturday }),
      rrule: { freq: "DAILY" },
    }),
    partsOfDay: [],
  });
  expect(savedSchedule({ ...draft, preset: "afterCompletion", everyDays: "7" }, null)).toEqual({
    schedule: AfterCompletionSchedule.make({ start: saturday, everyDays: 7 }),
    partsOfDay: [],
  });
});

it("keeps custom schedules with recurrence exceptions and absolute times intact", () => {
  const date = DateValue.make({ value: saturday });

  const custom = [
    RepeatingSchedule.make({
      start: date,
      exdates: [date],
      rrule: { freq: "MONTHLY", interval: 2, count: 4 },
    }),
    OnceSchedule.make({ due: UtcValue.make({ value: `${saturday}T18:00:00Z` }) }),
  ];

  for (const schedule of custom) {
    const original = { schedule, partsOfDay: ["morning"] as const };
    const editable = readSchedule(original, monday, "UTC");
    expect(editable.preset).toBe("custom");
    expect(savedSchedule(editable, original)).toEqual(original);
  }
});

it("reports incomplete schedule fields before attempting a write", () => {
  expect(writeSchedule({ ...draft, date: "2026-02-30" }, null)).toEqual(
    Result.fail("Enter a valid date."),
  );
  expect(writeSchedule({ ...draft, preset: "weekly" }, null)).toEqual(
    Result.fail("Choose at least one weekday."),
  );
  expect(writeSchedule({ ...draft, timing: "parts" }, null)).toEqual(
    Result.fail("Choose at least one part of the day."),
  );
  expect(writeSchedule({ ...draft, timing: "time", time: "" }, null)).toEqual(
    Result.fail("Enter a valid time."),
  );
  expect(writeSchedule({ ...draft, preset: "afterCompletion", everyDays: "1.5" }, null)).toEqual(
    Result.fail("Enter a whole number of days from 1 to 365."),
  );
});

it("round-trips supported presets, times, parts and weekdays", () => {
  const form = fc.record({
    preset: fc.constantFrom(...SchedulePreset.literals.filter((preset) => preset !== "custom")),
    date: fc.integer({ min: 1, max: 31 }).map((day) => `2026-12-${String(day).padStart(2, "0")}`),
    time: fc.constantFrom("09:30", "17:45:02"),
    timing: fc.constantFrom<ScheduleDraft["timing"]>("anytime", "parts", "time"),
    days: fc.uniqueArray(fc.constantFrom(...Weekday.literals), { minLength: 1 }),
    everyDays: fc.integer({ min: 1, max: 365 }).map(String),
    parts: fc.uniqueArray(fc.constantFrom(...PartOfDay.literals), { minLength: 1 }),
  });

  fc.assert(
    fc.property(form, (fields) => {
      const timing =
        fields.preset === "afterCompletion" && fields.timing === "time" ? "anytime" : fields.timing;

      const stored = savedSchedule({ ...fields, timeZone: zone, timing });
      const editable = readSchedule(stored, monday, "UTC");
      expect(editable.preset).not.toBe("custom");
      expect(savedSchedule(editable, stored)).toEqual(stored);
    }),
  );
});
