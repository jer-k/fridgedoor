import { Button } from "#components/ui/button";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { Textarea } from "#components/ui/textarea";
import { validateRecipe, type RecipeDraft, RecipeEdit } from "#domain/recipe-draft";
import { Component, View } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { MealsMessage as Message } from "./meal-draft.ts";
import { newMealId } from "./recipe-library.ts";

type Message = typeof Message.Type;

type TextField = (typeof RecipeEdit.cases.ChangedField.Type)["field"];

export const AddCookingStep = Html.ref("AddCookingStep", "button");

export const KeepRecipeDraft = Html.ref("KeepRecipeDraft", "button");

const fieldInput = {
  name: Html.ref("RecipeName", "input"),
  prepMinutes: Html.ref("RecipePrepMinutes", "input"),
  portions: Html.ref("RecipePortions", "input"),
  ingredientText: Html.ref("RecipeIngredients", "textarea"),
};

export function focusInvalidRecipeField(
  draft: typeof RecipeDraft.Type,
  { errors, stepErrors }: ReturnType<typeof validateRecipe>,
) {
  const fields = ["name", "prepMinutes", "portions", "ingredientText"] as const;
  const field = fields.find((field) => errors[field] !== undefined);
  const step = draft.steps[stepErrors.findIndex((error) => error !== undefined)];

  if (field === "ingredientText")
    return HtmlCommand.focus(fieldInput.ingredientText, () => Component.noop);

  if (field !== undefined) return HtmlCommand.focus(fieldInput[field], () => Component.noop);

  return step === undefined
    ? HtmlCommand.focus(AddCookingStep, () => Component.noop)
    : HtmlCommand.focus(cookingStepInput(step.id), () => Component.noop);
}

export function cookingStepInput(id: number) {
  return Html.ref(`CookingStep${id}`, "textarea");
}

export function moveCookingStepButton(id: number, direction: -1 | 1) {
  return Html.ref(`MoveCookingStep${id}-${direction}`, "button");
}

function Edited(edit: typeof RecipeEdit.Type) {
  return Message.EditedRecipe({ edit });
}

/** A button that gives the draft a new ID at each press, which `onPress` can't. */
export function SaveCopy(h: Html.H<Message>) {
  const button = Button(h, { key: "copy", label: "Start a new copy", type: "button" });

  const wrapper = h.div
    .key("copy")
    .on("click", () => Message.CopiedRecipeDraft({ mealId: newMealId() }));

  return View.build(wrapper, [button]);
}

function RecipeField(
  h: Html.H<Message>,
  draft: typeof RecipeDraft.Type,
  options: {
    readonly field: TextField;
    readonly label: string;
    readonly error: string | undefined;
    readonly locked: boolean;
    readonly hint?: string;
  },
) {
  const { field, label, error, hint, locked } = options;
  const value = draft[field];

  const onInput = (value: string) => Edited(RecipeEdit.cases.ChangedField.make({ field, value }));

  return h.div
    .key(field)
    .class(locked ? "meals-locked" : "")
    .children(
      Field(h, {
        key: field,
        label,
        error,
        hint: error === undefined ? hint : undefined,
        control: (control) =>
          field === "ingredientText"
            ? Textarea(h, {
                field: control,
                ref: fieldInput.ingredientText,
                value,
                rows: 5,
                readOnly: locked,
                onInput,
              })
            : Input(h, {
                field: control,
                ref: fieldInput[field],
                value,
                kind: field === "name" ? "text" : "decimal",
                maxLength: field === "name" ? 200 : undefined,
                readOnly: locked,
                onInput,
              }),
      }),
    );
}

function CookingSteps(
  h: Html.H<Message>,
  draft: typeof RecipeDraft.Type,
  error: string | undefined,
  stepErrors: ReadonlyArray<string | undefined> | undefined,
  locked: boolean,
) {
  const hint = h.id("recipe-steps-hint");

  const add = Button(h, {
    label: "Add step",
    ref: AddCookingStep,
    disabled: locked || draft.steps.length >= 100,
    onPress: Edited(RecipeEdit.cases.AddedStep.make({})),
  });

  return h.fieldset
    .class("recipe-step-fields")
    .attr("aria-describedby", hint)
    .children(
      h.legend("Cooking steps (optional)"),
      h.p
        .attr("id", hint)
        .class(error === undefined ? "meals-empty" : "recipe-steps-error")
        .children(
          error ??
            (draft.steps.length === 100
              ? "This recipe has 100 steps."
              : "Add each step in the order you want to cook it."),
        ),
      draft.steps.length > 0 &&
        h.ol
          .class("recipe-step-editor")
          .attr("role", "list")
          .children(
            draft.steps.map(({ id, text }, index) => {
              const position = index + 1;

              const field = Field(h, {
                key: `step-${id}`,
                label: `Step ${position}`,
                error: stepErrors?.[index],
                control: (control) =>
                  Textarea(h, {
                    field: control,
                    ref: cookingStepInput(id),
                    value: text,
                    rows: 2,
                    maxLength: 2000,
                    readOnly: locked,
                    onInput: (text) => Edited(RecipeEdit.cases.ChangedStep.make({ id, text })),
                  }),
              });

              const up = Button(h, {
                label: "Move up",
                accessibleLabel: `Move up step ${position}`,
                ref: moveCookingStepButton(id, -1),
                disabled: locked || index === 0,
                onPress: Edited(RecipeEdit.cases.MovedStep.make({ id, direction: -1 })),
              });

              const down = Button(h, {
                label: "Move down",
                accessibleLabel: `Move down step ${position}`,
                ref: moveCookingStepButton(id, 1),
                disabled: locked || position === draft.steps.length,
                onPress: Edited(RecipeEdit.cases.MovedStep.make({ id, direction: 1 })),
              });

              const remove = Button(h, {
                label: "Remove",
                accessibleLabel: `Remove step ${position}`,
                disabled: locked,
                onPress: Edited(RecipeEdit.cases.RemovedStep.make({ id })),
              });

              return h.li
                .key(String(id))
                .children(
                  h.div.class(locked ? "meals-locked" : "").children(field),
                  h.div
                    .class("recipe-step-actions")
                    .children(h.div.children(up), h.div.children(down), h.div.children(remove)),
                );
            }),
          ),
      h.div.class("recipe-step-add").children(add),
    );
}

export function RecipeFields(
  h: Html.H<Message>,
  draft: typeof RecipeDraft.Type,
  invalid: boolean,
  locked: boolean,
) {
  const validation = invalid ? validateRecipe(draft) : undefined;
  const errors = validation?.errors;

  const name = RecipeField(h, draft, {
    field: "name",
    label: "Meal name",
    error: errors?.name,
    locked,
  });

  const prepMinutes = RecipeField(h, draft, {
    field: "prepMinutes",
    label: "Prep time (minutes)",
    error: errors?.prepMinutes,
    locked,
  });

  const portions = RecipeField(h, draft, {
    field: "portions",
    label: "Portions",
    error: errors?.portions,
    locked,
  });

  const ingredients = RecipeField(h, draft, {
    field: "ingredientText",
    label: "Ingredients (optional)",
    error: errors?.ingredientText,
    hint: "Enter one ingredient per line. Include the quantity as you want it to appear.",
    locked,
  });

  return [
    name,
    h.div.class("editor-grid").children(prepMinutes, portions),
    h.p
      .class("meals-empty recipe-field-hint")
      .children("Prep time and portions are optional. Leave either blank to clear it."),
    ingredients,
    CookingSteps(h, draft, errors?.steps, validation?.stepErrors, locked),
  ];
}
