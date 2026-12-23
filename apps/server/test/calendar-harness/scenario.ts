export const timeZone = "America/Los_Angeles";

export const firstDay = "2026-03-01";

export const movedDay = "2026-03-08";

export const cancelledDay = "2026-03-15";

export const finalDay = "2026-03-22";

export const titles = {
  series: "Sunday rehearsal",
  moved: "Rehearsal moved",
  removed: "Library pickup",
  added: "Garden delivery",
  scheduled: "Scheduled pickup",
};

export const remoteGoogleId = "calendar-harness@example.test";

export const actions = ["change", "fail", "recover", "schedule", "restart"] as const;

export type Action = (typeof actions)[number];
