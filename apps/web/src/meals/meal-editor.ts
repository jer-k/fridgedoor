import type { DinnerDay, Meal } from "@fridgedoor/domain/dinners";
import { Effect, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import { Html } from "effect/ui/html";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Dialog, type DialogPart } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { Select } from "#components/ui/select";
import {
  MealsMessage as Message,
  MealDraft,
  MealWrite,
  type MealWriteAttempt,
  dinnerTitle,
} from "./meal-draft.ts";
import { calendarDateLabel } from "#domain/day-range";
import { KeepRecipeDraft, RecipeFields, SaveCopy } from "./recipe-fields.ts";
import { RecipeContent, mealEditorId } from "./recipe-library.ts";

type Message = typeof Message.Type;

type CurrentValue<A> = { readonly value: A } | { readonly unavailable: boolean };

export const DinnerName = Html.ref("DinnerName", "input");

export const DinnerConflictPanel = Html.ref("DinnerConflictPanel", "div");

export const RecipeConflictPanel = Html.ref("RecipeConflictPanel", "div");

export const MealWriteFailure = Html.ref("MealWriteFailure", "div");

/** Library dialog titles take no ref, so the content under the title takes its focus. */
export const MealPanel = Html.ref("MealPanel", "div");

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
  locked: boolean,
) {
  const choices = [
    { value: "", label: "Write a dinner" },
    ...meals.map(({ id, name }) => ({ value: id, label: name })),
  ];

  if (draft.mealId !== null && !meals.some(({ id }) => id === draft.mealId)) {
    choices.push({ value: draft.mealId, label: draft.originalMealName ?? "Selected meal" });
  }

  const type =
    choices.length > 1 &&
    Field(h, {
      key: "dinner-type",
      label: "Dinner type",
      kind: "popup",
      disabled: locked,
      control: (field) =>
        Select(h, {
          field,
          value: draft.mealId ?? "",
          options: choices,
          onSelect: (mealId) => Message.PickedMeal({ mealId: mealId || null }),
        }),
    });

  const name =
    draft.mealId === null &&
    h.div
      .key("dinner-name")
      .class(locked ? "meals-locked" : "")
      .children(
        Field(h, {
          key: "dinner-name",
          label: "Dinner name",
          error: invalid ? "Enter a dinner name between 1 and 200 characters." : undefined,
          control: (field) =>
            Input(h, {
              field,
              ref: DinnerName,
              value: draft.text,
              maxLength: 200,
              placeholder: "Leftovers",
              readOnly: locked,
              onInput: (text) => Message.ChangedDinnerText({ text }),
            }),
        }),
      );

  return [type, name];
}

function Reload(h: Html.H<Message>, label: string) {
  return Button(h, { key: "reload", label, onPress: Message.ClickedReloadMeals() });
}

function DinnerConflict(h: Html.H<Message>, current: CurrentValue<DinnerDay>) {
  const message = "This changed on another device. Your draft is still here.";
  const alert = Alert(h, { tone: "danger", live: true, message });

  const review = () => {
    if (!("value" in current)) {
      return current.unavailable
        ? Reload(h, "Reload current version")
        : h.p.attr("role", "status").children("Loading the current version…");
    }

    const keep = Button(h, {
      key: "keep",
      label: "Keep editing my draft",
      onPress: Message.ReviewedDinnerConflict({ version: current.value.version }),
    });

    return [
      h.p.class("meals-note").children(h.strong("Current version")),
      h.p.class("meals-note").children(dinnerTitle(current.value.dinner)),
      h.div.class("meals-review-actions").children(keep),
    ];
  };

  return h.div
    .key("conflict")
    .class("meals-review")
    .ref(DinnerConflictPanel)
    .attrs({ role: "group", tabindex: "-1", "aria-label": message })
    .children(alert, review());
}

function RecipeConflict(
  h: Html.H<Message>,
  current: CurrentValue<Meal>,
  creating: boolean,
  retried: boolean,
  locale: string,
) {
  const message = creating
    ? retried
      ? "This recipe may have been saved and then edited on another device. Your draft is still here."
      : "A meal already uses this ID. Your draft is still here."
    : "This meal changed on another device. Your draft is still here.";

  const alert = Alert(h, { tone: "danger", live: true, message });

  const choose = (version: string) => {
    if (creating && !retried) {
      return h.div.class("meals-review-actions").children(SaveCopy(h));
    }

    const keep = Button(h, {
      key: "keep",
      label: "Keep my changes",
      variant: "primary",
      onPress: Message.ReviewedRecipeChange({ version, keepEdits: true }),
    });

    const replace = Button(h, {
      key: "replace",
      label: "Use current recipe",
      onPress: Message.ReviewedRecipeChange({ version, keepEdits: false }),
    });

    return h.div
      .class("meals-review")
      .children(
        h.p.children(
          creating
            ? "Keep my changes applies only the edits you made after the first save attempt to the current recipe. Use current recipe discards your draft."
            : "Keep your changes to bring in the latest values for fields you haven’t edited. Use the current recipe to discard your edits.",
        ),
        h.div.class("meals-review-actions").children(keep, replace),
      );
  };

  const review = () => {
    if (!("value" in current)) {
      return current.unavailable
        ? Reload(h, "Reload current recipe")
        : h.p.attr("role", "status").children("Loading the current recipe…");
    }

    return [
      h.h3(current.value.name),
      h.details
        .class("recipe-conflict-details")
        .children(h.summary("View current recipe"), RecipeContent(h, current.value, locale, true)),
      choose(current.value.version),
    ];
  };

  return h.div
    .key("recipe-conflict")
    .class("meals-review recipe-conflict")
    .onMount(
      KeepRecipeFocusVisible({ revision: "value" in current ? current.value.version : null }),
    )
    .ref(RecipeConflictPanel)
    .attrs({
      id: h.id("recipe-conflict"),
      role: "group",
      tabindex: "-1",
      "aria-label": message,
    })
    .children(alert, review());
}

function DiscardRecipe(h: Html.H<Message>, unconfirmed: boolean) {
  const alert = Alert(h, {
    tone: "danger",
    live: true,
    message: unconfirmed
      ? "The save may already have reached the server. Discard this local draft and close?"
      : "Discard the changes to this recipe?",
  });

  const keep = Button(h, {
    key: "keep-draft",
    label: "Keep draft",
    variant: "primary",
    ref: KeepRecipeDraft,
    onPress: Message.KeptRecipeDraft(),
  });

  const discard = Button(h, {
    key: "discard-draft",
    label: "Discard draft",
    variant: "danger",
    onPress: Message.DiscardedRecipeDraft(),
  });

  return h.div
    .key("discard-recipe")
    .class("meals-review")
    .children(alert, h.div.class("meals-review-actions").children(keep, discard));
}

function WriteFailure(h: Html.H<Message>, status: "unconfirmed" | "missing", dinner: boolean) {
  const alert = Alert(h, {
    tone: "danger",
    live: true,
    message:
      status === "unconfirmed"
        ? "The server didn’t confirm the save. Retry to send the same change."
        : dinner
          ? "That meal is unavailable. Check your meal selection."
          : "This saved meal is no longer available.",
    action: status === "missing" && !dinner ? SaveCopy(h) : undefined,
  });

  return h.div
    .key("write-failure")
    .class("meals-failure")
    .ref(MealWriteFailure)
    .attr("tabindex", "-1")
    .children(alert);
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
  } = options;

  const dinner = MealDraft.guards.Dinner(draft);

  const status = attempt?.status;
  const busy = status === "saving";
  const unconfirmed = status === "unconfirmed";
  const locked = discarding || busy || unconfirmed;

  const clearing =
    attempt?.status === "saving" &&
    MealWrite.guards.Dinner(attempt.write) &&
    attempt.write.payload.dinner === null;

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

  const content = () => {
    if (draft === null) {
      if (reading === null) return [];

      if (reading.meal === undefined) {
        return [h.p.attr("role", "status").children("This recipe is unavailable.")];
      }

      const edit = h.div
        .key("edit")
        .class("recipe-reader-edit")
        .children(
          Button(h, {
            label: "Edit meal",
            variant: "primary",
            onPress: Message.OpenedRecipeEditor(),
          }),
        );

      return [edit, RecipeContent(h, reading.meal, locale)];
    }

    const clear =
      dinner &&
      draft.hasDinner &&
      !discarding &&
      h.div
        .key("clear")
        .class("meals-clear")
        .children(
          Button(h, {
            label: "Clear dinner",
            variant: "danger",
            disabled: !canSave,
            pending: clearing,
            onPress: Message.ClickedClearDinner(),
          }),
        );

    return [
      discarding && DiscardRecipe(h, unconfirmed),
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
        h.div.key("invalid").children(
          Alert(h, {
            tone: "danger",
            live: true,
            message: "Check the highlighted recipe fields and try again.",
          }),
        ),
      h.div
        .key("fields")
        .class("meals-fields")
        .attrs({ role: "group", "aria-disabled": locked ? "true" : undefined })
        .children(
          dinner
            ? DinnerFields(h, draft, meals, invalid, locked)
            : RecipeFields(h, draft.recipe, invalid, locked),
        ),
      busy && h.p.key("saving").class("meals-note").attr("role", "status").children("Saving…"),
      !discarding &&
        (status === "unconfirmed" || status === "missing") &&
        WriteFailure(h, status, dinner),
      dinner && status === "conflict" && DinnerConflict(h, currentDinner),
      !discarding &&
        recipeNeedsReview &&
        h.p
          .key("review-note")
          .class("meals-note")
          .attr("id", h.id("recipe-review-note"))
          .children("Review the current recipe before saving your draft."),
      clear,
    ];
  };

  const panel = h.div
    .ref(MealPanel)
    .class("meals-dialog")
    .attrs({ tabindex: "-1", role: "group", "aria-label": title })
    .children(content());

  const actions = (close: DialogPart<Message>) => {
    if (discarding) return [];

    if (draft === null) return [Button(h, { key: "close", label: "Close", part: close })];

    const cancel = Button(h, {
      key: "cancel",
      label: unconfirmed ? "Close" : "Cancel",
      part: close,
      disabled: busy,
    });

    const save = Button(h, {
      key: "save",
      label: unconfirmed ? "Retry save" : recipeNeedsReview ? "Review changes" : saveLabel,
      variant: "primary",
      type: unconfirmed ? "button" : "submit",
      onPress: unconfirmed ? Message.RetriedDinnerWrite() : undefined,
      describedBy: recipeNeedsReview && !unconfirmed ? h.id("recipe-review-note") : undefined,
      disabled: !unconfirmed && !recipeNeedsReview && (!canSave || clearing),
      pending: busy && !clearing,
    });

    return [cancel, save];
  };

  return Dialog(h, {
    id: mealEditorId(h),
    open: draft !== null || reading !== null,
    title,
    triggerId,
    keepOpenOnOutsidePress: true,
    focusTitle: draft === null,
    onClose: Message.ClosedDinnerEditor(),
    onSubmit: Message.SubmittedDinnerEditor(),
    children: [panel],
    actions,
  });
}
