import { expect, it } from "@effect/vitest";
import { isNightScheduled } from "../../src/display/night-schedule.ts";

const zone = "America/Los_Angeles";

const overnight = { enabled: true, start: "22:00", end: "07:00", version: 0 };

it("includes the start and excludes the end in the display's zone", () => {
  const active = (iso: string) => isNightScheduled(overnight, Date.parse(iso), zone);

  expect(active("2026-12-12T05:59:59Z")).toBe(false);
  expect(active("2026-12-12T06:00:00Z")).toBe(true);
  expect(active("2026-12-12T08:00:00Z")).toBe(true);
  expect(active("2026-12-12T14:59:59Z")).toBe(true);
  expect(active("2026-12-12T15:00:00Z")).toBe(false);
  expect(isNightScheduled(overnight, Date.parse("2026-12-12T06:00:00Z"), "UTC")).toBe(true);
  expect(isNightScheduled(overnight, Date.parse("2026-12-12T12:00:00Z"), "UTC")).toBe(false);
  expect(
    isNightScheduled({ ...overnight, enabled: false }, Date.parse("2026-12-12T12:00:00Z"), zone),
  ).toBe(false);
});

it("applies same-day hours and each occurrence of a repeated DST minute", () => {
  const schedule = { ...overnight, start: "01:15", end: "01:45" };
  const active = (iso: string) => isNightScheduled(schedule, Date.parse(iso), zone);

  expect(active("2026-11-01T08:14:00Z")).toBe(false);
  expect(active("2026-11-01T08:15:00Z")).toBe(true);
  expect(active("2026-11-01T08:45:00Z")).toBe(false);
  expect(active("2026-11-01T09:15:00Z")).toBe(true);
  expect(active("2026-11-01T09:45:00Z")).toBe(false);
});

it("starts after a spring-forward gap when the resulting local time is within the schedule", () => {
  const schedule = { ...overnight, start: "02:30", end: "03:30" };
  const active = (iso: string) => isNightScheduled(schedule, Date.parse(iso), zone);

  expect(active("2026-03-08T09:59:59Z")).toBe(false);
  expect(active("2026-03-08T10:00:00Z")).toBe(true);
  expect(active("2026-03-08T10:30:00Z")).toBe(false);
});
