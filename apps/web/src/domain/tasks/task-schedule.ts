import {
  DateString,
  DateValue,
  Weekday,
  ZonedValue,
  type TimeValue,
} from "@fridgedoor/calendar/model";
import {
  AfterCompletionSchedule,
  OnceSchedule,
  PartOfDay,
  RepeatingSchedule,
  type TaskDetails,
} from "@fridgedoor/domain/tasks";
import { Match, Predicate, Result, Schema } from "effect";

export const SchedulePreset = Schema.Literals([
  "once",
  "daily",
  "weekdays",
  "weekly",
  "afterCompletion",
  "custom",
]);

export const ScheduleDraft = Schema.Struct({
  preset: SchedulePreset,
  date: Schema.String,
  time: Schema.String,
  timeZone: Schema.String,
  timing: Schema.Literals(["anytime", "parts", "time"]),
  days: Schema.Array(Weekday),
  everyDays: Schema.String,
  parts: Schema.Array(PartOfDay),
});

export type ScheduleDraft = typeof ScheduleDraft.Type;

type ScheduledFields = Pick<TaskDetails, "schedule" | "partsOfDay">;

const weekdays: ReadonlyArray<typeof Weekday.Type> = ["MO", "TU", "WE", "TH", "FR"];

const orderedWeek = [...weekdays, "SA", "SU"];

const isDate = Schema.is(DateString);

const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;

export function defaultSchedule(today: string, timeZone: string): ScheduleDraft {
  return {
    preset: "once",
    date: today,
    time: "",
    timeZone,
    timing: "anytime",
    days: [],
    everyDays: "2",
    parts: [],
  };
}

function firstScheduledDate(date: string, days: ReadonlyArray<typeof Weekday.Type>) {
  const start = Temporal.PlainDate.from(date);
  const day = start.dayOfWeek - 1;

  const offset = orderedWeek.findIndex((_, index) =>
    days.some((selected) => selected === orderedWeek[(day + index) % 7]),
  );

  return start.add({ days: offset }).toString();
}

function readStart(start: TimeValue | undefined, draft: ScheduleDraft): ScheduleDraft {
  if (start === undefined) return { ...draft, date: "" };

  if (Predicate.isTagged("Date")(start)) return { ...draft, date: start.value };

  if (!Predicate.isTagged("ZonedDateTime")(start) || draft.parts.length !== 0) {
    return { ...draft, preset: "custom" };
  }

  return {
    ...draft,
    date: start.value.slice(0, 10),
    time: start.value.slice(11),
    timeZone: start.timeZone,
    timing: "time",
  };
}

export function readSchedule(
  original: ScheduledFields | null,
  today: string,
  timeZone: string,
): ScheduleDraft {
  const defaults = defaultSchedule(today, timeZone);

  if (original === null) return defaults;

  const { schedule, partsOfDay: parts } = original;
  const draft = { ...defaults, parts, timing: parts.length === 0 ? "anytime" : "parts" } as const;

  return Match.valueTags(schedule, {
    Once: ({ due }) => readStart(due, draft),
    AfterCompletion: ({ start, everyDays }): ScheduleDraft => ({
      ...draft,
      preset: "afterCompletion",
      date: start,
      everyDays: String(everyDays),
    }),
    Repeating: (schedule): ScheduleDraft => {
      const rule = schedule.rrule;
      const days = rule.byDay?.map(({ day }) => day) ?? [];
      const start = readStart(schedule.start, draft);

      if (
        schedule.exdates !== undefined ||
        Object.keys(rule).some((key) => key !== "freq" && key !== "byDay") ||
        start.preset === "custom"
      )
        return { ...start, preset: "custom" };

      if (rule.freq === "DAILY" && days.length === 0) return { ...start, preset: "daily" };

      if (
        rule.freq !== "WEEKLY" ||
        days.length === 0 ||
        new Set(days).size !== days.length ||
        firstScheduledDate(start.date, days) !== start.date
      )
        return { ...start, preset: "custom" };

      const preset =
        days.every((day, index) => day === weekdays[index]) && days.length === weekdays.length
          ? "weekdays"
          : "weekly";

      return { ...start, preset, days };
    },
  });
}

export function writeSchedule(
  draft: ScheduleDraft,
  original: ScheduledFields | null,
): Result.Result<ScheduledFields, string> {
  const { preset, date, time, timeZone, timing } = draft;

  if (preset === "custom") {
    return original === null
      ? Result.fail("Choose a schedule.")
      : Result.succeed({ schedule: original.schedule, partsOfDay: original.partsOfDay });
  }

  const partsOfDay = timing === "parts" ? draft.parts : [];

  if (timing === "parts" && partsOfDay.length === 0)
    return Result.fail("Choose at least one part of the day.");

  if (preset === "once" && date === "" && timing !== "time") {
    return Result.succeed({ schedule: OnceSchedule.make({}), partsOfDay });
  }

  if (!isDate(date)) return Result.fail("Enter a valid date.");

  if (preset === "afterCompletion") {
    const everyDays = Number(draft.everyDays);

    if (!Number.isInteger(everyDays) || everyDays < 1 || everyDays > 365) {
      return Result.fail("Enter a whole number of days from 1 to 365.");
    }

    return Result.succeed({
      schedule: AfterCompletionSchedule.make({ start: date, everyDays }),
      partsOfDay,
    });
  }

  if (timing === "time" && !clockTime.test(time)) return Result.fail("Enter a valid time.");

  const days = preset === "weekdays" ? weekdays : draft.days;
  const weekly = preset === "weekly" || preset === "weekdays";

  if (weekly && days.length === 0) return Result.fail("Choose at least one weekday.");

  const startDate = weekly ? firstScheduledDate(date, days) : date;

  if (!isDate(startDate)) return Result.fail("Choose an earlier start date.");

  const start =
    timing === "time"
      ? ZonedValue.make({
          value: `${startDate}T${time.length === 5 ? `${time}:00` : time}`,
          timeZone,
        })
      : DateValue.make({ value: startDate });

  const schedule =
    preset === "once"
      ? OnceSchedule.make({ due: start })
      : RepeatingSchedule.make({
          start,
          rrule: weekly
            ? { freq: "WEEKLY", byDay: days.map((day) => ({ day })) }
            : { freq: "DAILY" },
        });

  return Result.succeed({ schedule, partsOfDay });
}
