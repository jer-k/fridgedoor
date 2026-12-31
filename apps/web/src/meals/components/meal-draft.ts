import { DateString } from "@fridgedoor/calendar/model";
import { DinnerDay, DinnerWrite, Meal, MealDetails, MealId } from "@fridgedoor/domain/dinners";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { calendarClockMessageFields } from "#components/calendar-clock";
import { CalendarDate, calendarPeriod } from "#domain/calendars/day-range";
import { RecipeDraft, RecipeEdit, recipeDraft, validateRecipe } from "#domain/meals/recipe-draft";

const version = DinnerWrite.fields.version;

export const MealDraft = UiSchema.TaggedEnum({
  Dinner: {
    date: DateString,
    version,
    mealId: Schema.NullOr(MealId),
    originalMealName: Schema.NullOr(Schema.String),
    originalMealId: Schema.NullOr(MealId),
    originalText: Schema.String,
    text: Schema.String,
    hasDinner: Schema.Boolean,
    triggerId: Schema.String,
  },
  Meal: {
    mealId: MealId,
    recipe: RecipeDraft,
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
  createDraft: Schema.optionalKey(RecipeDraft),
  retried: Schema.optionalKey(Schema.Boolean),
});

export const DinnerIngredientReview = Schema.Struct({ date: DateString, meal: Meal });

export const MealsMessage = UiSchema.TaggedEnum({
  ...calendarClockMessageFields,
  ReceivedDinnerChange: {},
  PickedDinnerDate: { date: Schema.optional(CalendarDate) },
  ChangedDinnerMenu: { menu: Schema.NullOr(Schema.String) },
  OpenedDinnerEditor: { day: DinnerDay, triggerId: Schema.String },
  OpenedIngredientReview: DinnerIngredientReview.fields,
  ClosedIngredientReview: {},
  SearchedRecipes: { search: Schema.String },
  OpenedNewMeal: { mealId: MealId, triggerId: Schema.String },
  OpenedMealEditor: { meal: Meal, triggerId: Schema.String },
  LoadedCurrentRecipe: { meal: Meal },
  ChangedDinnerText: { text: Schema.String },
  PickedMeal: { mealId: Schema.NullOr(MealId) },
  EditedRecipe: { edit: RecipeEdit },
  CopiedRecipeDraft: { mealId: MealId },
  ReviewedRecipeChange: { version: Meal.fields.version, keepEdits: Schema.Boolean },
  KeptMealDraft: {},
  DiscardedMealDraft: {},
  CancelledMealDraft: {},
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
  const mealId = dinner?.kind === "meal" ? dinner.meal.id : null;
  const text = dinner?.kind === "text" ? dinner.text : "";

  return MealDraft.Dinner({
    date,
    version,
    text,
    originalText: text,
    hasDinner: dinner !== null,
    mealId,
    originalMealId: mealId,
    originalMealName: dinner?.kind === "meal" ? dinner.meal.name : null,
    triggerId,
  });
}

export function draftMeal(mealId: string, triggerId: string, meal?: Meal) {
  return MealDraft.Meal({
    mealId,
    recipe: recipeDraft(meal ?? null),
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

  const { details } = validateRecipe(draft.recipe);

  return details === undefined
    ? undefined
    : MealWrite.Meal({
        mealId: draft.mealId,
        version: draft.recipe.base?.version ?? null,
        details,
      });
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
