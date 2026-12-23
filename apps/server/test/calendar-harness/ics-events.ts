import { ics, vevent } from "../fake-ics-feed.ts";
import { cancelledDay, firstDay, movedDay, nextDay, timeZone, titles } from "./scenario.ts";

const compact = (date: string) => date.replaceAll("-", "");

const local = (property: string, day: string, time: string) =>
  `${property};TZID=${timeZone}:${compact(day)}T${time}`;

const event = (uid: string, title: string, start: string, ...properties: ReadonlyArray<string>) =>
  vevent(uid, title, ...properties).replace("DTSTART:20260101T090000Z", start);

export const allDay = (uid: string, title: string) =>
  event(
    uid,
    title,
    `DTSTART;VALUE=DATE:${compact(movedDay)}`,
    `DTEND;VALUE=DATE:${compact(nextDay)}`,
  );

const rehearsal = event(
  "rehearsal",
  titles.series,
  local("DTSTART", firstDay, "080000"),
  local("DTEND", firstDay, "090000"),
  "RRULE:FREQ=WEEKLY;COUNT=4",
);

const moved = event(
  "rehearsal",
  titles.moved,
  local("DTSTART", movedDay, "100000"),
  local("DTEND", movedDay, "110000"),
  local("RECURRENCE-ID", movedDay, "080000"),
);

const cancelled = event(
  "rehearsal",
  titles.series,
  local("DTSTART", cancelledDay, "080000"),
  local("RECURRENCE-ID", cancelledDay, "080000"),
  "STATUS:CANCELLED",
);

export const originalSeries = [rehearsal];

export const changedSeries = [rehearsal, moved, cancelled];

export const pickup = allDay("pickup", titles.removed);

export const delivery = allDay("delivery", titles.added);

export const revisedDelivery = allDay("delivery", titles.revised);

export const scheduled = allDay("scheduled", titles.scheduled);

export { ics };
