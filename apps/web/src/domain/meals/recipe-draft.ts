import { Meal, MealDetails } from "@fridgedoor/domain/dinners";
import { Schema, type Types } from "effect";

const RecipeStep = Schema.Struct({ id: Schema.Int, text: Schema.String });

export const RecipeDraft = Schema.Struct({
  base: Schema.NullOr(Meal),
  name: Schema.String,
  ingredientText: Schema.String,
  steps: Schema.Array(RecipeStep),
  nextStepId: Schema.Int,
  prepMinutes: Schema.String,
  portions: Schema.String,
});

export type RecipeDraft = typeof RecipeDraft.Type;

export const RecipeEdit = Schema.TaggedUnion({
  ChangedField: {
    field: Schema.Literals(["name", "ingredientText", "prepMinutes", "portions"]),
    value: Schema.String,
  },
  AddedStep: {},
  ChangedStep: { id: Schema.Int, text: Schema.String },
  MovedStep: { id: Schema.Int, direction: Schema.Literals([-1, 1]) },
  RemovedStep: { id: Schema.Int },
});

export function recipeDraft(base: Meal | null, firstStepId = 0): RecipeDraft {
  const steps = (base?.instructions ?? []).map((text, index) => ({
    id: firstStepId + index,
    text,
  }));

  return {
    base,
    name: base?.name ?? "",
    ingredientText: base?.ingredients.join("\n") ?? "",
    steps,
    nextStepId: firstStepId + steps.length,
    prepMinutes: base?.prepMinutes?.toString() ?? "",
    portions: base?.portions?.toString() ?? "",
  };
}

export function editRecipe(draft: RecipeDraft, edit: typeof RecipeEdit.Type): RecipeDraft {
  return RecipeEdit.match(edit, {
    ChangedField: ({ field, value }) => ({ ...draft, [field]: value }),
    AddedStep: () =>
      draft.steps.length >= 100
        ? draft
        : {
            ...draft,
            steps: [...draft.steps, { id: draft.nextStepId, text: "" }],
            nextStepId: draft.nextStepId + 1,
          },
    ChangedStep: ({ id, text }) => ({
      ...draft,
      steps: draft.steps.map((step) => (step.id === id ? { ...step, text } : step)),
    }),
    RemovedStep: ({ id }) => ({ ...draft, steps: draft.steps.filter((step) => step.id !== id) }),
    MovedStep: ({ id, direction }) => {
      const from = draft.steps.findIndex((step) => step.id === id);
      const to = from + direction;
      const step = draft.steps[from];

      if (step === undefined || to < 0 || to >= draft.steps.length) return draft;

      const steps = draft.steps.toSpliced(from, 1).toSpliced(to, 0, step);

      return { ...draft, steps };
    },
  });
}

const textFields = ["name", "ingredientText", "prepMinutes", "portions"] as const;

function changedSteps(draft: RecipeDraft, original: RecipeDraft) {
  return (
    draft.steps.length !== original.steps.length ||
    draft.steps.some(({ text }, index) => text !== original.steps[index]?.text)
  );
}

export function recipeHasChanges(draft: RecipeDraft) {
  const original = recipeDraft(draft.base);

  return (
    changedSteps(draft, original) || textFields.some((field) => draft[field] !== original[field])
  );
}

export function rebaseRecipe(
  draft: RecipeDraft,
  current: Meal,
  keepEdits: boolean,
  original = recipeDraft(draft.base),
): RecipeDraft {
  const latest = recipeDraft(current, draft.nextStepId);

  if (!keepEdits) return latest;

  const value = (field: (typeof textFields)[number]) =>
    draft[field] === original[field] ? latest[field] : draft[field];

  return {
    ...latest,
    name: value("name"),
    ingredientText: value("ingredientText"),
    prepMinutes: value("prepMinutes"),
    portions: value("portions"),
    steps: changedSteps(draft, original) ? draft.steps : latest.steps,
  };
}

function optionalNumber(text: string) {
  const value = text.trim();

  if (value === "") return null;

  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
}

export function validateRecipe(draft: RecipeDraft) {
  const original = recipeDraft(draft.base);

  const ingredients = draft.ingredientText
    .split(/\r\n|[\r\n\u0085\u2028\u2029]/)
    .filter((line) => line.trim());

  const instructions = draft.steps.map(({ text }) => text);
  const prepMinutes = optionalNumber(draft.prepMinutes);
  const portions = optionalNumber(draft.portions);

  const { fields } = MealDetails;

  const stepErrors = draft.steps.map(({ text }) =>
    Schema.is(fields.instructions)([text])
      ? undefined
      : "Enter step text of 1 to 2,000 characters.",
  );

  const errors = {
    name: Schema.is(fields.name)(draft.name)
      ? undefined
      : "Enter a meal name of 1 to 200 characters.",
    ingredientText: Schema.is(fields.ingredients)(ingredients)
      ? undefined
      : "Use up to 100 ingredient lines, each up to 500 characters.",
    steps: Schema.is(fields.instructions)(instructions)
      ? undefined
      : "Use up to 100 steps. Each step needs text and can be up to 2,000 characters.",
    prepMinutes: Schema.is(fields.prepMinutes)(prepMinutes)
      ? undefined
      : "Enter a whole number from 0 to 1,440, or leave it blank.",
    portions: Schema.is(fields.portions)(portions)
      ? undefined
      : "Enter a whole number from 1 to 100, or leave it blank.",
  };

  if (Object.values(errors).some((message) => message !== undefined)) {
    return { details: undefined, errors, stepErrors };
  }

  const details: Types.Mutable<MealDetails> = { name: draft.name, ingredients };

  if (changedSteps(draft, original)) details.instructions = instructions;

  if (draft.prepMinutes !== original.prepMinutes) details.prepMinutes = prepMinutes;

  if (draft.portions !== original.portions) details.portions = portions;

  return { details, errors, stepErrors };
}
