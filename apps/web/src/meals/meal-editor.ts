import type { DinnerDay, Meal } from "@fridgedoor/domain/dinners";
import { Effect, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import { Html } from "effect/ui/html";
import { EditorDialog } from "#components/editor-dialog";
import {
  MealsMessage as Message,
  MealDraft,
  type MealWriteAttempt,
  dinnerTitle,
} from "./meal-draft.ts";
import { calendarDateLabel } from "#domain/day-range";
import { KeepRecipeDraft, RecipeFields } from "./recipe-fields.ts";
import { RecipeContent, mealEditorId, newMealId } from "./recipe-library.ts";

type Message = typeof Message.Type;

type CurrentValue<A> = { readonly value: A } | { readonly unavailable: boolean };

export const DinnerName = Html.ref("DinnerName", "input");

export const DinnerConflictPanel = Html.ref("DinnerConflictPanel", "div");

export const RecipeConflictPanel = Html.ref("RecipeConflictPanel", "div");

export const MealWriteFailure = Html.ref("MealWriteFailure", "p");

/** A peer update inserts a review above the draft and can push the current control below the panel. */
const KeepRecipeFocusVisible = Mount.make(
  "KeepRecipeFocusVisible",
  { args: { revision: Schema.NullOr(Schema.String) } },
  (notice: HTMLElement, _, changes) =>
    Stream.runForEach(changes, () =>
      Effect.sync(() => {
        const active = notice.ownerDocument.activeElement;

        if (
          active !== null &&
          notice.closest("form")?.contains(active) &&
          !notice.contains(active)
        ) {
          active.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      }),
    ).pipe(Effect.as(Component.noop)),
);

function DinnerFields(
  h: Html.H<Message>,
  draft: typeof MealDraft.cases.Dinner.Type,
  meals: ReadonlyArray<Meal>,
  invalid: boolean,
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
      h.div.class("editor-field").children(
        h.label.attr("for", h.id("dinner-name")).children("Dinner name"),
        h.input
          .ref(DinnerName)
          .attrs({
            id: h.id("dinner-name"),
            maxlength: "200",
            placeholder: "Leftovers",
            "aria-invalid": invalid ? "true" : undefined,
            "aria-describedby": invalid ? h.id("dinner-name-error") : undefined,
          })
          .value(draft.text)
          .on("input", ({ value }) => Message.ChangedDinnerText({ text: value })),
        invalid &&
          h.span
            .class("editor-error")
            .attrs({ id: h.id("dinner-name-error"), role: "alert" })
            .children("Enter a dinner name between 1 and 200 characters."),
      ),
  ];
}

function DinnerConflict(h: Html.H<Message>, current: CurrentValue<DinnerDay>) {
  return h.div
    .key("conflict")
    .class("meals-conflict")
    .ref(DinnerConflictPanel)
    .attrs({ role: "group", tabindex: "-1", "aria-labelledby": h.id("dinner-conflict-message") })
    .children(
      h.p
        .attrs({ id: h.id("dinner-conflict-message"), role: "alert" })
        .children("This changed on another device. Your draft is still here."),
      "value" in current
        ? [
            h.p(h.strong("Current version")),
            h.p(dinnerTitle(current.value.dinner)),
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

function SaveCopy(h: Html.H<Message>) {
  return h.button
    .class("editor-button")
    .attr("type", "button")
    .on("click", () => Message.CopiedRecipeDraft({ mealId: newMealId() }))
    .children("Start a new copy");
}

function RecipeConflict(
  h: Html.H<Message>,
  current: CurrentValue<Meal>,
  creating: boolean,
  retried: boolean,
  locale: string,
) {
  return h.div
    .key("recipe-conflict")
    .class("meals-conflict recipe-conflict")
    .onMount(
      KeepRecipeFocusVisible({ revision: "value" in current ? current.value.version : null }),
    )
    .ref(RecipeConflictPanel)
    .attrs({
      id: h.id("recipe-conflict"),
      role: "group",
      tabindex: "-1",
      "aria-labelledby": h.id("recipe-conflict-message"),
    })
    .children(
      h.p
        .attrs({ id: h.id("recipe-conflict-message"), role: "alert" })
        .children(
          creating
            ? retried
              ? "This recipe may have been saved and then edited on another device. Your draft is still here."
              : "A meal already uses this ID. Your draft is still here."
            : "This meal changed on another device. Your draft is still here.",
        ),
      "value" in current
        ? [
            h.h3(current.value.name),
            h.details
              .class("recipe-conflict-details")
              .children(
                h.summary("View current recipe"),
                RecipeContent(h, current.value, locale, true),
              ),
            creating && !retried
              ? SaveCopy(h)
              : h.div.children(
                  h.p(
                    creating
                      ? "Keep my changes applies only the edits you made after the first save attempt to the current recipe. Use current recipe discards your draft."
                      : "Keep your changes to bring in the latest values for fields you haven’t edited. Use the current recipe to discard your edits.",
                  ),
                  h.div.class("recipe-card-actions").children(
                    h.button
                      .class("editor-button editor-primary")
                      .attr("type", "button")
                      .on(
                        "click",
                        Message.ReviewedRecipeChange({
                          version: current.value.version,
                          keepEdits: true,
                        }),
                      )
                      .children("Keep my changes"),
                    h.button
                      .class("editor-button")
                      .attr("type", "button")
                      .on(
                        "click",
                        Message.ReviewedRecipeChange({
                          version: current.value.version,
                          keepEdits: false,
                        }),
                      )
                      .children("Use current recipe"),
                  ),
                ),
          ]
        : current.unavailable
          ? h.button
              .class("editor-button")
              .attr("type", "button")
              .on("click", Message.ClickedReloadMeals())
              .children("Reload current recipe")
          : h.p.attr("role", "status").children("Loading the current recipe…"),
    );
}

function DiscardRecipe(h: Html.H<Message>, unconfirmed: boolean) {
  return h.div
    .key("discard-recipe")
    .class("meals-conflict")
    .children(
      h.p
        .attr("role", "alert")
        .children(
          unconfirmed
            ? "The save may already have reached the server. Discard this local draft and close?"
            : "Discard the changes to this recipe?",
        ),
      h.div
        .class("recipe-card-actions")
        .children(
          h.button
            .class("editor-button editor-primary")
            .attr("type", "button")
            .ref(KeepRecipeDraft)
            .on("click", Message.KeptRecipeDraft())
            .children("Keep draft"),
          h.button
            .class("editor-button editor-danger")
            .attr("type", "button")
            .on("click", Message.DiscardedRecipeDraft())
            .children("Discard draft"),
        ),
    );
}

export function MealEditor(
  h: Html.H<Message>,
  options: {
    readonly draft: typeof MealDraft.Type | null;
    readonly attempt: typeof MealWriteAttempt.Type | null;
    readonly invalid: boolean;
    readonly discarding: boolean;
    readonly meals: ReadonlyArray<Meal>;
    readonly reading: { readonly meal: Meal | undefined } | null;
    readonly triggerId: string | undefined;
    readonly currentDinner: CurrentValue<DinnerDay>;
    readonly currentMeal: CurrentValue<Meal>;
    readonly mealChanged: boolean;
    readonly locale: string;
    readonly density: "wall" | undefined;
  },
) {
  const {
    draft,
    attempt,
    invalid,
    discarding,
    meals,
    reading,
    triggerId,
    currentDinner,
    currentMeal,
    mealChanged,
    locale,
    density,
  } = options;

  const dinner = MealDraft.guards.Dinner(draft);
  const status = attempt?.status;
  const busy = status === "saving";

  const recipeNeedsReview = !dinner && (mealChanged || status === "conflict");
  const canSave = !mealChanged && (status === undefined || (status === "missing" && dinner));
  const saveLabel = dinner ? "Save dinner" : "Save meal";

  const title =
    draft === null
      ? (reading?.meal?.name ?? "Recipe")
      : dinner
        ? `Dinner for ${calendarDateLabel(draft.date, locale)}`
        : draft.recipe.base === null
          ? "New meal"
          : "Edit meal";

  return EditorDialog(h, {
    id: mealEditorId(h),
    open: draft !== null || reading !== null,
    focusHeading: reading !== null,
    triggerId,
    density,
    panelClass: dinner ? "meals-editor" : "meals-editor recipe-panel",
    title,
    onClose: () => Message.ClosedDinnerEditor(),
    content: (close) =>
      draft === null
        ? [
            h.div
              .class("editor-actions recipe-reader-actions")
              .children(
                close("Close"),
                reading?.meal !== undefined &&
                  h.button
                    .class("editor-button editor-primary")
                    .attr("type", "button")
                    .on("click", Message.OpenedRecipeEditor())
                    .children("Edit meal"),
              ),
            reading?.meal === undefined
              ? h.p.attr("role", "status").children("This recipe is unavailable.")
              : RecipeContent(h, reading.meal, locale),
          ]
        : h.form.on("submit", Message.SubmittedDinnerEditor()).children(
            discarding && DiscardRecipe(h, status === "unconfirmed"),
            !discarding &&
              !dinner &&
              recipeNeedsReview &&
              RecipeConflict(
                h,
                currentMeal,
                draft.recipe.base === null,
                attempt?.retried === true,
                locale,
              ),
            !discarding &&
              !dinner &&
              invalid &&
              h.p
                .class("editor-error")
                .attr("role", "alert")
                .children("Check the highlighted recipe fields and try again."),
            h.fieldset
              .key("fields")
              .class(discarding ? "recipe-fields-dimmed" : "")
              .disabled(discarding || busy || status === "unconfirmed")
              .children(
                dinner
                  ? DinnerFields(h, draft, meals, invalid)
                  : RecipeFields(h, draft.recipe, invalid),
              ),
            status === "saving" && h.p.attr("role", "status").children("Saving…"),
            !discarding &&
              status === "unconfirmed" &&
              h.p
                .class("editor-error")
                .ref(MealWriteFailure)
                .attrs({ role: "alert", tabindex: "-1" })
                .children("The server didn’t confirm the save. Retry to send the same change."),
            !discarding &&
              status === "missing" &&
              h.p
                .class("editor-error")
                .ref(MealWriteFailure)
                .attrs({ role: "alert", tabindex: "-1" })
                .children(
                  dinner
                    ? "That meal is unavailable. Check your meal selection."
                    : "This saved meal is no longer available.",
                ),
            dinner && status === "conflict" && DinnerConflict(h, currentDinner),
            !discarding &&
              recipeNeedsReview &&
              h.p
                .key("review-note")
                .attr("id", h.id("recipe-review-note"))
                .children("Review the current recipe before saving your draft."),
            !discarding &&
              h.div
                .key("actions")
                .class("editor-actions editor-action-groups")
                .children(
                  dinner && draft.hasDinner
                    ? h.div
                        .class("editor-destructive-actions")
                        .children(
                          h.button
                            .class("editor-button editor-danger")
                            .attr("type", "button")
                            .disabled(!canSave)
                            .on("click", Message.ClickedClearDinner())
                            .children("Clear dinner"),
                        )
                    : !dinner &&
                        status === "missing" &&
                        h.div.class("editor-destructive-actions").children(SaveCopy(h)),
                  h.div.class("editor-action-pair").children(
                    close(status === "unconfirmed" ? "Close" : "Cancel", busy),
                    status === "unconfirmed"
                      ? h.button
                          .class("editor-button editor-primary")
                          .attr("type", "button")
                          .on("click", Message.RetriedDinnerWrite())
                          .children("Retry save")
                      : h.button
                          .class("editor-button editor-primary")
                          .attrs({
                            type: "submit",
                            "aria-controls": recipeNeedsReview
                              ? h.id("recipe-conflict")
                              : undefined,
                            "aria-describedby": recipeNeedsReview
                              ? h.id("recipe-review-note")
                              : undefined,
                          })
                          .disabled(!canSave && !recipeNeedsReview)
                          .children(recipeNeedsReview ? "Review changes" : saveLabel),
                  ),
                ),
          ),
  });
}
