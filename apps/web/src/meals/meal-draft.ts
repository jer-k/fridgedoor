import { DateString } from "@fridgedoor/calendar/model";
import { DinnerDay, DinnerWrite, Meal, MealDetails, MealId } from "@fridgedoor/domain/dinners";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { calendarClockMessageFields } from "../calendar/calendar-clock.ts";
import { CalendarDate, calendarPeriod } from "../calendar/day-range.ts";

const version = DinnerWrite.fields.version;

export const MealDraft = UiSchema.TaggedEnum({
  Dinner: {
    date: DateString,
    version,
    mealId: Schema.NullOr(MealId),
    originalMealName: Schema.NullOr(Schema.String),
    text: Schema.String,
    hasDinner: Schema.Boolean,
    triggerId: Schema.String,
  },
  Meal: {
    mealId: MealId,
    version,
    name: Schema.String,
    ingredientText: Schema.String,
    triggerId: Schema.String,
  },
});

export const MealWrite = UiSchema.TaggedEnum({
  Dinner: { date: DateString, payload: DinnerWrite },
  Meal: { mealId: MealId, version, details: MealDetails },
});

export const MealWriteError = Schema.Literals(["conflict", "missing", "unconfirmed"]);

export const MealWriteAttempt = Schema.Struct({
  write: MealWrite,
  status: Schema.Union([Schema.Literal("saving"), MealWriteError]),
});

export const DinnerIngredientReview = Schema.Struct({ date: DateString, meal: Meal });

export const MealsMessage = UiSchema.TaggedEnum({
  ...calendarClockMessageFields,
  ReceivedDinnerChange: {},
  PickedDinnerDate: { date: Schema.optional(CalendarDate) },
  OpenedDinnerEditor: { day: DinnerDay, triggerId: Schema.String },
  OpenedIngredientReview: DinnerIngredientReview.fields,
  ClosedIngredientReview: {},
  OpenedNewMeal: { mealId: MealId, triggerId: Schema.String },
  OpenedMealEditor: { meal: Meal, triggerId: Schema.String },
  ChangedDinnerText: { text: Schema.String },
  PickedMeal: { mealId: Schema.NullOr(MealId) },
  ChangedMealName: { name: Schema.String },
  ChangedIngredients: { ingredientText: Schema.String },
  SubmittedDinnerEditor: {},
  ClickedClearDinner: {},
  RetriedDinnerWrite: {},
  ClickedReloadMeals: {},
  ClosedDinnerEditor: {},
  ReviewedDinnerConflict: { version },
  SavedDinnerWrite: {},
  FailedDinnerWrite: { reason: MealWriteError },
});

export function draftDinner({ date, dinner, version }: DinnerDay, triggerId: string) {
  return MealDraft.Dinner({
    date,
    version,
    text: dinner?.kind === "text" ? dinner.text : "",
    hasDinner: dinner !== null,
    mealId: dinner?.kind === "meal" ? dinner.meal.id : null,
    originalMealName: dinner?.kind === "meal" ? dinner.meal.name : null,
    triggerId,
  });
}

export function draftMeal(mealId: string, triggerId: string, meal?: Meal) {
  return MealDraft.Meal({
    mealId,
    version: meal?.version ?? null,
    name: meal?.name ?? "",
    ingredientText: meal?.ingredients.join("\n") ?? "",
    triggerId,
  });
}

export function writeDraft(draft: typeof MealDraft.Type) {
  if (MealDraft.guards.Dinner(draft)) {
    const payload: DinnerWrite = {
      version: draft.version,
      dinner:
        draft.mealId === null
          ? { kind: "text", text: draft.text }
          : { kind: "meal", mealId: draft.mealId },
    };

    return Schema.is(DinnerWrite)(payload)
      ? MealWrite.Dinner({ date: draft.date, payload })
      : undefined;
  }

  const details: MealDetails = {
    name: draft.name,
    ingredients: draft.ingredientText
      .split(/\r\n|[\r\n\u0085\u2028\u2029]/)
      .filter((line) => line.trim()),
  };

  return Schema.is(MealDetails)(details)
    ? MealWrite.Meal({ mealId: draft.mealId, version: draft.version, details })
    : undefined;
}

export function dinnerTitle(dinner: DinnerDay["dinner"]) {
  return dinner === null
    ? "No dinner planned"
    : dinner.kind === "text"
      ? dinner.text
      : dinner.meal.name;
}

export function dinnerWeek(date: string) {
  const period = calendarPeriod(date, 7);
  const from = period.dateAt(period.index);
  const to = Temporal.PlainDate.from(from).add({ days: 7 }).toString();

  return { from, to, period };
}
