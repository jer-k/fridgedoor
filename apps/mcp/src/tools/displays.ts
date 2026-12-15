import { area } from "../endpoint-tool.ts";

const display = area("displays");

export const displayTools = [
  display("get", "displays_get", {
    description: "Read a display's preferences and revision by UUID v4 display ID.",
  }),
  display("update", "displays_update", {
    description: "Replace a display's preferences using its current revision.",
  }),
  display("getNightSchedule", "displays_get_night_schedule", {
    description:
      "Read a display's night schedule and revision. Times are local wall-clock times in the display's current time zone.",
  }),
  display("updateNightSchedule", "displays_set_night_schedule", {
    description:
      "Replace a display's night schedule using its current revision. Use HH:mm in the display's current time zone.",
    fields: {
      start: "Local HH:mm when the night schedule begins.",
      end: "Local HH:mm when the night schedule ends.",
    },
  }),
];
