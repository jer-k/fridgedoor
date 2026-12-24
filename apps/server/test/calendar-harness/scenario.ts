export const timeZone = "America/Los_Angeles";

export const firstDay = "2026-03-01";

export const movedDay = "2026-03-08";

export const cancelledDay = "2026-03-15";

export const nextDay = "2026-03-09";

export const titles = {
  series: "Sunday rehearsal",
  moved: "Rehearsal moved",
  removed: "Library pickup",
  added: "Garden delivery",
  revised: "Delivery rescheduled",
  scheduled: "Scheduled pickup",
};

export const secondGoogleId = "lessons@example.test";

export const remoteGoogleId = "calendar-harness@example.test";

export const caldavUsername = "ada@example.test";

export const remoteCalDavHref = "https://p07-caldav.icloud.com/home/family/";

export const icsFeedUrl = "https://calendar.example.test/fixture.ics";

export const providers = ["google", "caldav", "ics"] as const;

export type Provider = (typeof providers)[number];

export const actions = [
  "inventory",
  "lose-write",
  "race",
  "fail-list",
  "fail-token",
  "reader",
  "primary",
  "secondary",
  "writer",
  "read-scope",
  "remote-edit",
  "change",
  "revise",
  "fail",
  "recover",
  "schedule",
  "read-validators",
  "restart",
  "verify",
] as const;

export type Action = (typeof actions)[number];
