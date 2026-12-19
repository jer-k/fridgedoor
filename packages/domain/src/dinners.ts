import { DateString } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { Conflict, NotFound } from "./shared.ts";
import { ListItemText } from "./lists.ts";

const version = Schema.String.check(Schema.isUUID());

const text = Schema.String.check(
  Schema.makeFilter(
    (value) => value.trim().length > 0 && value.isWellFormed() && !value.includes("\0"),
    {
      expected: "nonblank text without null characters or unpaired surrogates",
    },
  ),
);

const name = text.check(Schema.isMaxLength(200));

const ingredients = Schema.Array(ListItemText).check(Schema.isMaxLength(100));

const instructions = Schema.Array(text.check(Schema.isMaxLength(2000))).check(
  Schema.isMaxLength(100),
);

const prepMinutes = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1440 }));

const portions = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }));

/** Client-assigned meal identifier, stable across retries and safe to use in a URL path. */
export const MealId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/));

/** Meal write. Omit ingredients to empty them. Omit recipe fields to preserve them on update. */
export const MealDetails = Schema.Struct({
  name,
  ingredients: Schema.optionalKey(ingredients),
  instructions: Schema.optionalKey(instructions),
  prepMinutes: Schema.optionalKey(Schema.NullOr(prepMinutes)),
  portions: Schema.optionalKey(Schema.NullOr(portions)),
});

/** Decoded details for a meal create or update. */
export type MealDetails = typeof MealDetails.Type;

/** Versioned reusable meal with optional recipe details and ordered, unparsed ingredient lines. */
export const Meal = Schema.Struct({
  id: MealId,
  name,
  ingredients,
  instructions: Schema.optionalKey(instructions),
  prepMinutes: Schema.optionalKey(prepMinutes),
  portions: Schema.optionalKey(portions),
  version,
});

/** Decoded meal as returned by the library and by dinners referencing it. */
export type Meal = typeof Meal.Type;

const textDinner = Schema.Struct({ kind: Schema.Literal("text"), text: name });

const mealReference = Schema.Struct({ kind: Schema.Literal("meal"), mealId: MealId });

const resolvedMeal = Schema.Struct({ kind: Schema.Literal("meal"), meal: Meal });

/** Conditional date replacement. Null dinner clears the date. Null version addresses a never-written date. */
export const DinnerWrite = Schema.Struct({
  version: Schema.NullOr(version),
  dinner: Schema.NullOr(Schema.Union([textDinner, mealReference])),
});

/** Decoded write for a single date. */
export type DinnerWrite = typeof DinnerWrite.Type;

/** A date slot and its own revision. Meal references resolve to the current meal on each read. */
export const DinnerDay = Schema.Struct({
  date: DateString,
  version: Schema.NullOr(version),
  dinner: Schema.NullOr(Schema.Union([textDinner, resolvedMeal])),
});

/** Decoded date slot, including empty slots and cleared slots with a revision. */
export type DinnerDay = typeof DinnerDay.Type;

/** Maximum number of calendar dates returned by one dinner range read. */
export const dinnerRangeLimit = 31;

/** HTTP 400 when the half-open dinner range is empty, reversed or too long. */
export class InvalidDinnerRange extends Schema.TaggedError<
  InvalidDinnerRange,
  { readonly brand: unique symbol }
>()("InvalidDinnerRange", { maxDays: Schema.Int }) {}

const missing = NotFound.pipe(HttpApiSchema.status(404));

const conflict = Conflict.pipe(HttpApiSchema.status(409));

const dateParams = { date: DateString };

const mealParams = { mealId: MealId };

/** Date-keyed dinner planning, including reads of empty slots and conditional replacement. */
export class DinnersGroup extends HttpApiGroup.make("dinners").add(
  HttpApiEndpoint.get("list", "/api/dinners", {
    query: { from: DateString, to: DateString },
    success: Schema.Array(DinnerDay),
    error: InvalidDinnerRange.pipe(HttpApiSchema.status(400)),
  }),
  HttpApiEndpoint.get("get", "/api/dinners/:date", { params: dateParams, success: DinnerDay }),
  HttpApiEndpoint.put("set", "/api/dinners/:date", {
    params: dateParams,
    payload: DinnerWrite,
    success: DinnerDay,
    error: [missing, conflict],
  }),
) {}

/** Reusable meal library with client-generated IDs and version-checked updates. */
export class MealsGroup extends HttpApiGroup.make("meals").add(
  HttpApiEndpoint.get("list", "/api/meals", { success: Schema.Array(Meal) }),
  HttpApiEndpoint.get("get", "/api/meals/:mealId", {
    params: mealParams,
    success: Meal,
    error: missing,
  }),
  HttpApiEndpoint.post("create", "/api/meals", {
    payload: Schema.Struct({ id: MealId, ...MealDetails.fields }),
    success: Meal.pipe(HttpApiSchema.status(201)),
    error: conflict,
  }),
  HttpApiEndpoint.put("update", "/api/meals/:mealId", {
    params: mealParams,
    payload: Schema.Struct({ ...MealDetails.fields, version }),
    success: Meal,
    error: [missing, conflict],
  }),
) {}
