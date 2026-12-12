import type { DinnerDay, Meal } from "@fridgedoor/domain/dinners";
import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import {
  MealsMessage as Message,
  MealDraft,
  type MealWriteAttempt,
  dinnerTitle,
} from "./meal-draft.ts";
import { calendarDateLabel } from "../calendar/day-range.ts";

type Message = typeof Message.Type;

type CurrentValue = { readonly value: DinnerDay | Meal } | { readonly unavailable: boolean };

export function mealEditorId<M>(h: Html.H<M>) {
  return h.id("meal-editor");
}

function DinnerFields(
  h: Html.H<Message>,
  draft: typeof MealDraft.cases.Dinner.Type,
  meals: ReadonlyArray<Meal>,
) {
  const choices = meals.map(({ id, name }) => h.option.key(id).attr("value", id).children(name));

  if (draft.mealId !== null && !meals.some(({ id }) => id === draft.mealId)) {
    choices.push(
      h.option
        .key(draft.mealId)
        .attr("value", draft.mealId)
        .children(draft.originalMealName ?? "Selected meal"),
    );
  }

  return [
    choices.length > 0 &&
      h.label.class("editor-field").children(
        "Dinner type",
        h.select
          .value(draft.mealId ?? "")
          .on("change", ({ value }) => Message.PickedMeal({ mealId: value || null }))
          .children(h.option.attr("value", "").children("Write a dinner"), choices),
      ),
    draft.mealId === null &&
      h.label.class("editor-field").children(
        "Dinner name",
        h.input
          .attrs({ maxlength: "200", placeholder: "Leftovers" })
          .value(draft.text)
          .on("input", ({ value }) => Message.ChangedDinnerText({ text: value })),
      ),
  ];
}

function MealFields(h: Html.H<Message>, draft: typeof MealDraft.cases.Meal.Type) {
  const ingredients = h.id("meal-ingredients");
  const hint = h.id("meal-ingredients-hint");

  return [
    h.label.class("editor-field").children(
      "Meal name",
      h.input
        .attr("maxlength", "200")
        .value(draft.name)
        .on("input", ({ value }) => Message.ChangedMealName({ name: value })),
    ),
    h.div.class("editor-field").children(
      h.label.attr("for", ingredients).children("Ingredients (optional)"),
      h.textarea
        .attrs({ id: ingredients, rows: "5", "aria-describedby": hint })
        .value(draft.ingredientText)
        .on("input", ({ value }) => Message.ChangedIngredients({ ingredientText: value })),
      h.span.attr("id", hint).children("Enter one ingredient per line."),
    ),
  ];
}

function ConflictReview(h: Html.H<Message>, current: CurrentValue) {
  return h.div
    .key("conflict")
    .class("meals-conflict")
    .children(
      h.p
        .attr("role", "alert")
        .children("This changed on another device. Your draft is still here."),
      "value" in current
        ? [
            h.p(h.strong("Current version")),
            "dinner" in current.value
              ? h.p(dinnerTitle(current.value.dinner))
              : h.div(
                  h.p(current.value.name),
                  current.value.ingredients.length > 0 &&
                    h.ol(current.value.ingredients.map((line) => h.li(line))),
                ),
            h.button
              .class("editor-button")
              .attr("type", "button")
              .on("click", Message.ReviewedDinnerConflict({ version: current.value.version }), {
                preventDefault: true,
              })
              .children("Keep editing my draft"),
          ]
        : current.unavailable
          ? h.button
              .class("editor-button")
              .attr("type", "button")
              .on("click", Message.ClickedReloadMeals())
              .children("Reload current version")
          : h.p.attr("role", "status").children("Loading the current version…"),
    );
}

export function MealEditor(
  h: Html.H<Message>,
  draft: typeof MealDraft.Type | null,
  attempt: typeof MealWriteAttempt.Type | null,
  invalid: boolean,
  meals: ReadonlyArray<Meal>,
  current: CurrentValue,
  locale: string,
  density: "wall" | undefined,
) {
  const status = attempt?.status;
  const busy = status === "saving";
  const canEdit = status === undefined || status === "missing";

  const title =
    draft === null
      ? ""
      : MealDraft.guards.Dinner(draft)
        ? `Dinner for ${calendarDateLabel(draft.date, locale)}`
        : draft.version === null
          ? "New meal"
          : "Edit meal";

  return Dialog(h, {
    props: {
      open: draft !== null,
      id: mealEditorId(h),
      triggerId: draft?.triggerId,
      disablePointerDismissal: true,
    },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => Message.ClosedDinnerEditor(),
      Settled: () => undefined,
    },
    view: (dialog) =>
      draft === null
        ? View.text("")
        : (dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("editor-backdrop")),
            dialog.viewport(h.div.class("editor-viewport")).children(
              dialog
                .popup(h.div.class("editor-panel meals-editor").attr("data-density", density))
                .children(
                  dialog.title(h.h2).children(title),
                  h.form.on("submit", Message.SubmittedDinnerEditor()).children(
                    h.fieldset
                      .disabled(busy || status === "unconfirmed")
                      .children(
                        MealDraft.guards.Dinner(draft)
                          ? DinnerFields(h, draft, meals)
                          : MealFields(h, draft),
                      ),
                    invalid &&
                      h.p
                        .class("editor-error")
                        .attr("role", "alert")
                        .children(
                          MealDraft.guards.Dinner(draft)
                            ? "Enter a dinner name between 1 and 200 characters."
                            : "Enter a meal name between 1 and 200 characters. Use up to 100 ingredient lines, with at most 500 characters each.",
                        ),
                    status === "saving" && h.p.attr("role", "status").children("Saving…"),
                    status === "unconfirmed" &&
                      h.p
                        .class("editor-error")
                        .attr("role", "alert")
                        .children(
                          "The server didn’t confirm the save. Retry to send the same change.",
                        ),
                    status === "missing" &&
                      h.p
                        .class("editor-error")
                        .attr("role", "alert")
                        .children(
                          MealDraft.guards.Dinner(draft)
                            ? "That meal is unavailable. Check your meal selection."
                            : "This saved meal is no longer available.",
                        ),
                    status === "conflict" && ConflictReview(h, current),
                    h.div
                      .key("actions")
                      .class("editor-actions")
                      .children(
                        MealDraft.guards.Dinner(draft) &&
                          draft.hasDinner &&
                          h.button
                            .class("editor-button editor-danger")
                            .attr("type", "button")
                            .disabled(!canEdit)
                            .on("click", Message.ClickedClearDinner())
                            .children("Clear dinner"),
                        dialog
                          .close(
                            h.button.class("editor-button").attr("type", "button").disabled(busy),
                          )
                          .children(status === "unconfirmed" ? "Close" : "Cancel"),
                        status === "unconfirmed"
                          ? h.button
                              .class("editor-button editor-primary")
                              .attr("type", "button")
                              .on("click", Message.RetriedDinnerWrite())
                              .children("Retry save")
                          : h.button
                              .class("editor-button editor-primary")
                              .attr("type", "submit")
                              .disabled(!canEdit)
                              .children(
                                MealDraft.guards.Dinner(draft) ? "Save dinner" : "Save meal",
                              ),
                      ),
                  ),
                ),
            ),
          ) ?? View.text("")),
  });
}
