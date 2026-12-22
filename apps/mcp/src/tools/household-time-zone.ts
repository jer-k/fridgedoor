import { adminWriteGuidance, area } from "../endpoint-tool.ts";

const timeZone = area("householdTimeZone");

export const householdTimeZoneTools = [
  timeZone("get", "household_time_zone_get", {
    description:
      "Read the configured IANA time zone and its revision. Use it for board dates, reads and actions. If null, use the chosen device zone.",
  }),
  timeZone("update", "household_time_zone_update", {
    description: `Change the household-wide board time zone or reset it to device-local behavior. Reuse the original arguments if the result is unknown. ${adminWriteGuidance}`,
    fields: {
      timeZone: "An IANA time zone such as America/Los_Angeles, or null to reset.",
      version: "Current revision from household_time_zone_get.",
    },
    destructive: true,
    idempotent: true,
    conflictAdvice:
      "Call household_time_zone_get and review the current setting before making another change.",
  }),
];
