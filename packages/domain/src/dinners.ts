import { DateString } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api";
import { Conflict, NotFound } from "./shared.ts";
import { ListId, ListItemText, SharedList } from "./lists.ts";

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

const maxMealIngredients = 100;

const ingredients = Schema.Array(ListItemText).check(Schema.isMaxLength(maxMealIngredients));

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

const maxWeekIngredients = 7 * maxMealIngredients;

const groceryId = Schema.String.check(
  Schema.isPattern(
    /^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-(?:[1-9]\d?|100)$/,
  ),
).annotate({ description: "Opaque ID for a dated line of a specific meal revision." });

const groceryIds = Schema.Array(groceryId).check(
  Schema.isMaxLength(maxWeekIngredients),
  Schema.isUnique(),
);

const reviewVersion = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/)).annotate({
  description: "Opaque snapshot revision returned by the review.",
});

/** Seven consecutive local dates and the named destination, with deliberate pantry omissions. */
export const WeekGroceriesReviewRequest = Schema.Struct({
  start: DateString,
  listId: ListId,
  pantryExcludedIds: groceryIds.annotate({
    description: "IDs of individual dated lines the household already has.",
  }),
});

/** Decoded inputs to the weekly groceries review. */
export type WeekGroceriesReviewRequest = typeof WeekGroceriesReviewRequest.Type;

const groceriesDay = Schema.Struct({
  date: DateString,
  version: Schema.NullOr(version),
  dinner: Schema.NullOr(
    Schema.Union([
      textDinner,
      Schema.Struct({ kind: Schema.Literal("missingMeal"), mealId: MealId }),
      Schema.Struct({
        kind: Schema.Literal("meal"),
        mealId: MealId,
        name,
        version,
        ingredientCount: Schema.Int,
      }),
    ]),
  ),
});

const ingredientSource = Schema.Struct({
  id: groceryId,
  date: DateString,
  line: Schema.Int,
  pantryExcluded: Schema.Boolean,
});

const ingredientGroup = Schema.Struct({
  text: ListItemText,
  count: Schema.Int.annotate({ description: "Total source lines with this exact text." }),
  sources: Schema.Array(ingredientSource).annotate({
    description: "Individually selectable dated lines and their pantry exclusions.",
  }),
  activeMatchCount: Schema.Int.annotate({
    description:
      "Number of unchecked list items with the exact text. Each source remains selectable.",
  }),
});

/** A read-only snapshot with one group per exact string and every source date and line. */
export const WeekGroceriesReview = Schema.Struct({
  destination: SharedList,
  reviewVersion,
  days: Schema.Array(groceriesDay),
  ingredients: Schema.Array(ingredientGroup),
});

/** Decoded weekly groceries review and its opaque revision. */
export type WeekGroceriesReview = typeof WeekGroceriesReview.Type;

/** Explicit commit of individual ingredient lines against a reviewed plan and destination. */
export const WeekGroceriesCommit = Schema.Struct({
  ...WeekGroceriesReviewRequest.fields,
  requestId: ListId,
  reviewVersion,
  selectedIds: groceryIds.check(Schema.isMinLength(1)).annotate({
    description: "Approved source IDs in list order. Each source creates its own item.",
  }),
});

/** Decoded weekly groceries commit, including its replay key. */
export type WeekGroceriesCommit = typeof WeekGroceriesCommit.Type;

/** Durable result mapping the selected ingredient lines to their new list items. */
export const WeekGroceriesReceipt = Schema.Struct({
  listId: ListId,
  added: Schema.Array(Schema.Struct({ ingredientId: groceryId, itemId: ListId })),
});

/** Decoded weekly groceries commit receipt. */
export type WeekGroceriesReceipt = typeof WeekGroceriesReceipt.Type;

/** HTTP 400 for a week outside the date range or an invalid pantry or selection ID. */
export class InvalidWeekGroceries extends Schema.TaggedError<
  InvalidWeekGroceries,
  { readonly brand: unique symbol }
>()("InvalidWeekGroceries", { reason: Schema.Literals(["week", "pantry", "selection"]) }) {}

/** HTTP 409 when the dinner plan, recipes or destination changed since review. */
export class WeekGroceriesChanged extends Schema.TaggedError<
  WeekGroceriesChanged,
  { readonly brand: unique symbol }
>()("WeekGroceriesChanged", { listId: ListId }) {}

const missing = NotFound.pipe(HttpApiSchema.status(404));

const conflict = Conflict.pipe(HttpApiSchema.status(409));

const invalidGroceries = InvalidWeekGroceries.pipe(HttpApiSchema.status(400));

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
  HttpApiEndpoint.post("reviewWeekGroceries", "/api/dinner-groceries/review", {
    payload: WeekGroceriesReviewRequest,
    success: WeekGroceriesReview,
    error: [missing, invalidGroceries],
  }).annotate(
    OpenApi.Description,
    "Review seven dates for a named list. Exact text groups show counts, active matches and individually selectable sources.",
  ),
  HttpApiEndpoint.post("commitWeekGroceries", "/api/dinner-groceries/commit", {
    payload: WeekGroceriesCommit,
    success: WeekGroceriesReceipt,
    error: [
      missing,
      conflict,
      invalidGroceries,
      WeekGroceriesChanged.pipe(HttpApiSchema.status(409)),
    ],
  }).annotate(
    OpenApi.Description,
    "Atomically add one item per approved dated line, up to 700. Keep the exact payload and request ID for retries.",
  ),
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
