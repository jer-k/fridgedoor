import { area } from "../endpoint-tool.ts";

const preparation = area("departurePreparation");

const boardTimeZone =
  "Use the zone from household_time_zone_get. If it returns null, use the chosen device zone.";

export const preparationTools = [
  preparation("get", "departure_preparation_get", {
    description: "Read saved preparation links and revisions for an event.",
    output: "preparation",
  }),
  preparation("choices", "departure_preparation_choices", {
    description: "List chore slots eligible to prepare for an event in the given board time zone.",
    fields: { timeZone: boardTimeZone },
    output: "choices",
  }),
  preparation("list", "departure_preparation_list", {
    description:
      "Read preparation checklists for departures in a half-open instant range in the board time zone.",
    fields: {
      timeZone: boardTimeZone,
      from: "Inclusive start instant with explicit offset.",
      to: "Exclusive end instant with explicit offset.",
    },
    output: "checklists",
  }),
  preparation("change", "departure_preparation_change", {
    description:
      "Link or unlink a chore slot from an event using the current event, travel and checklist revisions. For a new link, use the zone from household_time_zone_get or, if null, the chosen device zone.",
    destructive: true,
    idempotent: true,
  }),
  preparation("setCompletion", "departure_preparation_set_completion", {
    description:
      "Complete or undo a linked chore together with its checklist entry. Reuse the operation ID and arguments on retry.",
    fields: { timeZone: boardTimeZone },
    idempotent: true,
    destructive: true,
  }),
];
