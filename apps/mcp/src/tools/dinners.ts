import { area } from "../endpoint-tool.ts";

const dinner = area("dinners");

const meal = area("meals");

export const dinnerTools = [
  dinner("list", "dinners_list", {
    description:
      "Read a half-open range of 1 to 31 household-local dates, including empty slots and their revisions.",
    fields: {
      from: "Inclusive local date (YYYY-MM-DD).",
      to: "Exclusive local date (YYYY-MM-DD).",
    },
    output: "dinners",
  }),
  dinner("get", "dinners_get", {
    description: "Read the dinner slot and revision for one household-local YYYY-MM-DD date.",
  }),
  dinner("set", "dinners_set", {
    description:
      "Set a local date's dinner using the slot revision. Pass text, a reusable meal reference, or null to clear.",
    fields: {
      date: "Household-local date (YYYY-MM-DD).",
      dinner: "Text dinner, reusable meal ID reference, or null to clear the slot.",
    },
    destructive: true,
    idempotent: true,
  }),
  meal("list", "meals_list", {
    description: "List reusable meals with ingredients and revisions.",
    output: "meals",
  }),
  meal("get", "meals_get", {
    description: "Read a reusable meal with its ordered ingredient lines and revision.",
  }),
  meal("create", "meals_create", {
    description: "Save a reusable meal with a client-generated ID and up to 100 ingredient lines.",
    idempotent: true,
  }),
  meal("update", "meals_update", {
    description: "Replace a reusable meal's name and ingredient lines using its current revision.",
    destructive: true,
    idempotent: true,
  }),
];
