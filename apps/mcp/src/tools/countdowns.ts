import { area } from "../endpoint-tool.ts";

const countdown = area("countdowns");

export const countdownTools = [
  countdown("list", "countdowns_list", {
    description: "List countdowns ordered by their household-local calendar dates.",
    output: "countdowns",
  }),
  countdown("get", "countdowns_get", { description: "Read one countdown and its revision." }),
  countdown("create", "countdowns_create", {
    description: "Create a countdown with a fresh ID, a label and a local YYYY-MM-DD target date.",
    idempotent: true,
  }),
  countdown("update", "countdowns_update", {
    description:
      "Change a countdown's label and local YYYY-MM-DD target date using its current revision.",
    idempotent: true,
  }),
  countdown("remove", "countdowns_delete", {
    description: "Delete a countdown using its current revision.",
    idempotent: true,
  }),
];
