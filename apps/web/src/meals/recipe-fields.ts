import { validateRecipe, type RecipeDraft, RecipeEdit } from "#domain/recipe-draft";
import { Component } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { MealsMessage as Message } from "./meal-draft.ts";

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

function Field(
  h: Html.H<Message>,
  draft: typeof RecipeDraft.Type,
  options: {
    readonly field: TextField;
    readonly label: string;
    readonly error: string | undefined;
    readonly hint?: string;
  },
) {
  const { field, label, error, hint } = options;
  const inputId = h.id(`recipe-${field}`);
  const helpId = h.id(`recipe-${field}-help`);
  const help = error ?? hint;

  const attrs = {
    id: inputId,
    "aria-describedby": help === undefined ? undefined : helpId,
    "aria-invalid": error === undefined ? undefined : "true",
  } satisfies Html.Attributes;

  const onInput = ({ value }: { readonly value: string }) =>
    Edited(RecipeEdit.cases.ChangedField.make({ field, value }));

  const input =
    field === "ingredientText"
      ? h.textarea
          .attrs({ ...attrs, rows: "5" })
          .ref(fieldInput.ingredientText)
          .value(draft[field])
          .on("input", onInput)
      : h.input
          .attrs({
            ...attrs,
            ...(field === "name" ? { maxlength: "200" } : { inputmode: "numeric" }),
          })
          .ref(fieldInput[field])
          .value(draft[field])
          .on("input", onInput);

  return h.div.class("editor-field").children(
    h.label.attr("for", inputId).children(label),
    input,
    help !== undefined &&
      h.span
        .attr("id", helpId)
        .attr("data-error", error === undefined ? undefined : "")
        .children(help),
  );
}

function CookingSteps(
  h: Html.H<Message>,
  draft: typeof RecipeDraft.Type,
  error: string | undefined,
  stepErrors: ReadonlyArray<string | undefined> | undefined,
) {
  const hint = h.id("recipe-steps-hint");

  return h.fieldset
    .class("recipe-step-fields")
    .attr("aria-describedby", hint)
    .children(
      h.legend("Cooking steps (optional)"),
      h.p
        .attr("id", hint)
        .class(error === undefined ? "meals-empty" : "editor-error")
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
              const label = `Step ${position}`;
              const error = stepErrors?.[index];
              const inputId = h.id(`recipe-step-${id}`);
              const errorId = h.id(`recipe-step-${id}-error`);

              return h.li.key(String(id)).children(
                h.div.class("editor-field").children(
                  h.label.attr("for", inputId).children(label),
                  h.textarea
                    .attrs({
                      id: inputId,
                      rows: "2",
                      maxlength: "2000",
                      "aria-invalid": error === undefined ? undefined : "true",
                      "aria-describedby": error === undefined ? undefined : errorId,
                    })
                    .ref(cookingStepInput(id))
                    .value(text)
                    .on("input", ({ value }) =>
                      Edited(RecipeEdit.cases.ChangedStep.make({ id, text: value })),
                    ),
                  error !== undefined &&
                    h.span.attrs({ id: errorId, "data-error": "" }).children(error),
                ),
                h.div
                  .class("recipe-step-actions")
                  .children(
                    StepAction(
                      h,
                      `Move step ${position} up`,
                      "Move up",
                      index === 0,
                      Edited(RecipeEdit.cases.MovedStep.make({ id, direction: -1 })),
                    ).ref(moveCookingStepButton(id, -1)),
                    StepAction(
                      h,
                      `Move step ${position} down`,
                      "Move down",
                      position === draft.steps.length,
                      Edited(RecipeEdit.cases.MovedStep.make({ id, direction: 1 })),
                    ).ref(moveCookingStepButton(id, 1)),
                    StepAction(
                      h,
                      `Remove step ${position}`,
                      "Remove",
                      false,
                      Edited(RecipeEdit.cases.RemovedStep.make({ id })),
                    ),
                  ),
              );
            }),
          ),
      h.button
        .class("editor-button")
        .attr("type", "button")
        .ref(AddCookingStep)
        .disabled(draft.steps.length >= 100)
        .on("click", Edited(RecipeEdit.cases.AddedStep.make({})))
        .children("Add step"),
    );
}

function StepAction(
  h: Html.H<Message>,
  label: string,
  text: string,
  unavailable: boolean,
  message: Message,
) {
  return h.button
    .class("editor-button")
    .attrs({
      type: "button",
      "aria-label": label,
      "aria-disabled": unavailable ? "true" : undefined,
    })
    .on("click", () => (unavailable ? undefined : message))
    .children(text);
}

export function RecipeFields(h: Html.H<Message>, draft: typeof RecipeDraft.Type, invalid: boolean) {
  const validation = invalid ? validateRecipe(draft) : undefined;
  const errors = validation?.errors;

  return [
    Field(h, draft, { field: "name", label: "Meal name", error: errors?.name }),
    h.div.class("editor-grid").children(
      Field(h, draft, {
        field: "prepMinutes",
        label: "Prep time (minutes)",
        error: errors?.prepMinutes,
      }),
      Field(h, draft, { field: "portions", label: "Portions", error: errors?.portions }),
    ),
    h.p
      .class("meals-empty recipe-field-hint")
      .children("Prep time and portions are optional. Leave either blank to clear it."),
    Field(h, draft, {
      field: "ingredientText",
      label: "Ingredients (optional)",
      error: errors?.ingredientText,
      hint: "Enter one ingredient per line. Include the quantity as you want it to appear.",
    }),
    CookingSteps(h, draft, errors?.steps, validation?.stepErrors),
  ];
}
