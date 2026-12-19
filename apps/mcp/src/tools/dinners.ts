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
  dinner("reviewWeekGroceries", "dinners_review_week_groceries", {
    description:
      "Review seven days of planned ingredients for a named shared list. Show the counts of dated lines and active exact matches for each text, then let the user choose each line individually.",
    fields: {
      start: "First of seven consecutive household-local dates (YYYY-MM-DD).",
      listId: "The destination list ID from lists_list. Show the returned destination name.",
      pantryExcludedIds:
        "Source IDs of individual lines the user already has. Send [] for a fresh review, then review with only the source IDs the user excludes.",
    },
    readOnly: true,
  }),
  dinner("commitWeekGroceries", "dinners_commit_week_groceries", {
    description:
      "Atomically add one item per approved ingredient line, including repeated lines and lines with active exact matches. On an unconfirmed response retry the exact inputs with the same request ID.",
    fields: {
      start: "Start date used in the review.",
      listId: "Confirmed destination ID from dinners_review_week_groceries.",
      pantryExcludedIds: "The same excluded source IDs used in the confirmed review.",
      reviewVersion: "Opaque review version returned by dinners_review_week_groceries.",
      selectedIds:
        "One to 700 confirmed source IDs in the desired list order. Select individual dated lines with pantryExcluded: false. An active exact match is only a review cue.",
      requestId:
        "A new household-wide ID for this commit. Preserve it and every field for retries.",
    },
    idempotent: true,
    conflictAdvice:
      "This request ID already belongs to a different committed request. Retry with the original arguments or review again and use a new ID for a new commit.",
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
