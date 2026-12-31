import { expect, it } from "@effect/vitest";
import {
  RecipeEdit,
  editRecipe,
  recipeDraft,
  recipeHasChanges,
  rebaseRecipe,
  validateRecipe,
} from "#domain/meals/recipe-draft";
import { beanTacos, updatedBeanTacos } from "../../meals/components/recipes.cases.ts";

it("omits untouched recipe fields and preserves exact ingredient lines", () => {
  const draft = editRecipe(
    recipeDraft(beanTacos),
    RecipeEdit.cases.ChangedField.make({
      field: "name",
      value: "Tacos",
    }),
  );

  expect(validateRecipe(draft).details).toEqual({
    name: "Tacos",
    ingredients: beanTacos.ingredients,
  });
});

it("validates numeric limits and retains multiline and duplicate steps in order", () => {
  const draft = recipeDraft(beanTacos);
  const first = "  Soak the beans.\r\nDrain before cooking.  ";

  const withSteps = editRecipe(
    editRecipe(draft, RecipeEdit.cases.ChangedStep.make({ id: 0, text: first })),
    RecipeEdit.cases.ChangedStep.make({
      id: 2,
      text: first,
    }),
  );

  const reordered = editRecipe(
    withSteps,
    RecipeEdit.cases.MovedStep.make({ id: 1, direction: -1 }),
  );

  expect(validateRecipe({ ...reordered, prepMinutes: "0", portions: "100" }).details).toEqual({
    name: beanTacos.name,
    ingredients: beanTacos.ingredients,
    instructions: [beanTacos.instructions?.[1], first, first],
    prepMinutes: 0,
    portions: 100,
  });
  expect(validateRecipe({ ...draft, portions: "1e2" }).errors.portions).toBeDefined();
  expect(validateRecipe({ ...draft, prepMinutes: "1441" }).errors.prepMinutes).toBeDefined();
  expect(validateRecipe({ ...draft, portions: "0" }).errors.portions).toBeDefined();
  expect(
    validateRecipe(editRecipe(draft, RecipeEdit.cases.AddedStep.make({}))).errors.steps,
  ).toBeDefined();
});

it("can replace a conflicting draft with the current recipe or keep deliberate clears", () => {
  const draft = { ...recipeDraft(beanTacos), steps: [], prepMinutes: "", portions: "" };

  expect(recipeHasChanges(draft)).toBe(true);
  expect(recipeHasChanges(rebaseRecipe(draft, updatedBeanTacos, false))).toBe(false);
  expect(validateRecipe(rebaseRecipe(draft, updatedBeanTacos, true)).details).toEqual({
    name: updatedBeanTacos.name,
    ingredients: updatedBeanTacos.ingredients,
    instructions: [],
    prepMinutes: null,
    portions: null,
  });
});
