import { expect, it } from "@effect/vitest";
import type { Occurrence } from "@fridgedoor/calendar/model";
import { projectToday, todayRange } from "#domain/today/day-projection";
import { allDay, timed } from "../../today/components/today-fixtures.ts";

const pacific = "America/Los_Angeles";

const project = (now: string, ...occurrences: ReadonlyArray<Occurrence>) =>
  projectToday(occurrences, now, todayRange(now, pacific));

it.each([
  [pacific, "2026-03-08", "2026-03-08T19:00:00Z", "2026-03-08T08:00:00Z", "2026-03-09T07:00:00Z"],
  [pacific, "2026-11-01", "2026-11-01T20:00:00Z", "2026-11-01T07:00:00Z", "2026-11-02T08:00:00Z"],
  [
    "America/Sao_Paulo",
    "2018-11-04",
    "2018-11-04T03:00:00Z",
    "2018-11-04T03:00:00Z",
    "2018-11-05T02:00:00Z",
  ],
  [
    "America/Havana",
    "2026-11-01",
    "2026-11-01T05:15:00Z",
    "2026-11-01T04:00:00Z",
    "2026-11-02T05:00:00Z",
  ],
])("uses the first real instant of the local day in %s on %s", (timeZone, date, now, from, to) => {
  const range = todayRange(now, timeZone);

  expect(range.query).toEqual({ from, to, timeZone });
  expect(range.dates.from).toBe(date);
});

it("advances the query and Agenda bounds together at local midnight", () => {
  const before = todayRange("2026-03-08T07:59:59Z", pacific);
  const after = todayRange("2026-03-08T08:00:00Z", pacific);

  expect(before.dates).toEqual({ from: "2026-03-07", to: "2026-03-08" });
  expect(after.dates).toEqual({ from: "2026-03-08", to: "2026-03-09" });
  expect(before.query.to).toBe(after.query.from);
});

it("uses resolved instants through a gap and both sides of a repeated local hour", () => {
  const acrossGap = timed("night shift", "2026-03-08T09:45:00Z", "2026-03-08T10:15:00Z");
  const first = timed("first 1:30", "2026-11-01T08:30:00Z", "2026-11-01T08:45:00Z");
  const second = timed("second 1:30", "2026-11-01T09:30:00Z", "2026-11-01T09:45:00Z");

  expect(project("2026-03-08T10:00:00Z", acrossGap).hero).toBe(acrossGap);
  expect(project("2026-11-01T08:35:00Z", first).hero).toBe(first);
  expect(project("2026-11-01T08:35:00Z", second, first)).toEqual({
    status: "remaining",
    hero: second,
    remaining: [first],
  });
  expect(project("2026-11-01T08:45:00Z", first, second)).toEqual({
    status: "remaining",
    hero: second,
    remaining: [],
  });
});

it("keeps all-day and overlapping events and removes only the selected calendar occurrence", () => {
  const overnight = timed("overnight", "2026-12-01T04:00:00Z", "2026-12-02T04:00:00Z");
  const allDayVisit = allDay("visit", "2026-11-30", "2026-12-02");
  const current = timed("class", "2026-12-01T18:00:00Z", "2026-12-01T19:00:00Z");
  const alternate = timed("class", "2026-12-01T18:00:00Z", "2026-12-01T19:00:00Z", "school");
  const next = timed("pickup", "2026-12-01T18:20:00Z", "2026-12-01T18:30:00Z");
  const later = timed("walk", "2026-12-02T03:00:00Z", "2026-12-02T03:30:00Z");

  expect(
    project("2026-12-01T18:00:00Z", allDayVisit, alternate, later, overnight, current, next),
  ).toEqual({
    status: "remaining",
    hero: current,
    remaining: [allDayVisit, alternate, later, overnight, next],
  });
  expect(project("2026-12-01T18:00:00Z", allDayVisit)).toEqual({
    status: "remaining",
    hero: null,
    remaining: [allDayVisit],
  });
  expect(project("2026-12-01T18:00:00Z", later, next).hero).toBe(next);
});

it("features an imminent pickup while leaving an overnight event in the agenda", () => {
  const overnight = timed("overnight", "2026-12-01T04:00:00Z", "2026-12-02T04:00:00Z");
  const pickup = timed("pickup", "2026-12-01T18:05:00Z", "2026-12-01T18:30:00Z");
  const reminder = timed("reminder", "2026-12-01T18:00:00Z", "2026-12-01T18:00:00Z");

  expect(project("2026-12-01T18:00:00Z", overnight, pickup, reminder)).toEqual({
    status: "remaining",
    hero: reminder,
    remaining: [overnight, pickup],
  });
  expect(project("2026-12-01T18:00:01Z", overnight, reminder, pickup)).toEqual({
    status: "remaining",
    hero: pickup,
    remaining: [overnight],
  });
  expect(project("2026-12-01T18:06:00Z", overnight, pickup).hero).toBe(pickup);
});

it("keeps all-day events after timed events finish and removes them at midnight", () => {
  const holiday = allDay("holiday", "2026-12-01", "2026-12-02");
  const finished = timed("pickup", "2026-12-01T18:05:00Z", "2026-12-01T18:30:00Z");

  expect(project("2026-12-02T07:59:59Z", holiday, finished)).toEqual({
    status: "remaining",
    hero: null,
    remaining: [holiday],
  });
  expect(project("2026-12-02T08:00:00Z", holiday, finished).status).toBe("empty");
});

it("drops out-of-day results after rollover and distinguishes an empty day from a finished one", () => {
  const midnight = "2026-12-02T08:00:00Z";
  const yesterday = allDay("holiday", "2026-12-01", "2026-12-02");
  const untilMidnight = timed("late shift", "2026-12-02T06:00:00Z", midnight);
  const tomorrow = timed("next shift", "2026-12-03T08:00:00Z", "2026-12-03T09:00:00Z");
  const atMidnight = timed("reminder", midnight, midnight);

  expect(project(midnight, yesterday, untilMidnight, tomorrow)).toEqual({
    status: "empty",
    hero: null,
    remaining: [],
  });
  expect(project("2026-12-02T07:59:59Z", atMidnight, yesterday).remaining).toEqual([yesterday]);
  expect(project(midnight, atMidnight).hero).toBe(atMidnight);
  expect(project("2026-12-02T08:00:01Z", atMidnight)).toEqual({
    status: "finished",
    hero: null,
    remaining: [],
  });
});

it("keeps the upcoming event in the agenda when Up next is hidden", () => {
  const now = "2026-12-02T09:00:00Z";
  const event = timed("Library visit", "2026-12-02T10:00:00Z", "2026-12-02T11:00:00Z");
  const schedule = projectToday([event], now, todayRange(now, "UTC"), false);

  expect(schedule.hero).toBeNull();
  expect(schedule.remaining).toEqual([event]);
});

it("projects a new household day without moving timed or all-day events", () => {
  const now = "2026-11-01T07:30:20Z";
  const evening = todayRange(now, "Pacific/Honolulu");
  const morning = todayRange(now, "America/New_York");
  const holiday = allDay("November holiday", "2026-11-01", "2026-11-02");
  const call = timed("Family call", "2026-11-01T07:45:00Z", "2026-11-01T08:00:00Z");

  expect(evening.dates.from).toBe("2026-10-31");
  expect(morning.dates.from).toBe("2026-11-01");
  expect(projectToday([holiday, call], now, evening, false).remaining).toEqual([call]);
  expect(projectToday([holiday, call], now, morning, false).remaining).toEqual([holiday, call]);
});
