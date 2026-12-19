import { area } from "../endpoint-tool.ts";

const dinner = area("dinners");

const meal = area("meals");

const mealFields = {
  name: "Meal name, up to 200 characters.",
  ingredients:
    "Ordered ingredient lines with quantities and spacing intact. Omit or pass [] to empty.",
  instructions:
    "Up to 100 ordered cooking steps. Omit to leave unchanged on update, or pass [] to clear.",
  prepMinutes:
    "Whole minutes from 0 to 1440. Omit to leave unchanged on update, or pass null to clear.",
  portions:
    "Whole portions from 1 to 100. Omit to leave unchanged on update, or pass null to clear.",
};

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
    description:
      "List reusable meals with ordered ingredients, optional recipe details and revisions.",
    output: "meals",
  }),
  meal("get", "meals_get", {
    description:
      "Read a reusable meal with ingredients, cooking instructions, prep minutes, portions and its revision.",
  }),
  meal("create", "meals_create", {
    description:
      "Save a reusable meal with ingredients and optional recipe details. Retry an unconfirmed create with the original ID and arguments.",
    fields: {
      id: "Client-generated meal ID. Reuse it only when retrying the same create.",
      ...mealFields,
    },
    conflictAdvice:
      "Read the meal with meals_get. If it is a different meal, choose a fresh ID for the create.",
    idempotent: true,
  }),
  meal("update", "meals_update", {
    description:
      "Replace a reusable meal's name and ingredients and edit any supplied recipe details using its current revision. Retry an unconfirmed update with the original arguments and revision.",
    fields: mealFields,
    conflictAdvice:
      "Refetch the meal with meals_get and review the current recipe before updating with its revision.",
    destructive: true,
    idempotent: true,
  }),
];
