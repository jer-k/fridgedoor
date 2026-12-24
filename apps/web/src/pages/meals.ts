import { presentRead, shownReadValue } from "#domain/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { UtcDateTime } from "@fridgedoor/calendar/model";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Meal, type DinnerDay } from "@fridgedoor/domain/dinners";
import { GetDinnerDay, GetMeal, ListDinnerDays, ListMeals } from "#queries/dinners";
import { DateNavigator } from "#components/date-navigator";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { PageHeader } from "#components/ui/page-header";
import { Effect, Layer, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, Subscription, type View } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { visibleCalendarClock } from "../components/calendar-clock.ts";
import { calendarDateLabel, calendarPeriodLabel } from "#domain/day-range";
import {
  RecipeEdit,
  editRecipe,
  rebaseRecipe,
  recipeHasChanges,
  validateRecipe,
} from "#domain/recipe-draft";
import { IngredientReview } from "../meals/ingredient-review.ts";
import {
  DinnerIngredientReview,
  MealDraft,
  MealWrite,
  MealWriteAttempt,
  MealWriteError,
  MealsMessage as Message,
  RecipeSelection,
  dinnerTitle,
  dinnerWeek,
  draftDinner,
  draftMeal,
  writeDraft,
} from "../meals/meal-draft.ts";
import {
  DinnerConflictPanel,
  DinnerName,
  MealEditor,
  MealPanel,
  MealWriteFailure,
  RecipeConflictPanel,
} from "../meals/meal-editor.ts";
import {
  AddCookingStep,
  KeepRecipeDraft,
  cookingStepInput,
  focusInvalidRecipeField,
  moveCookingStepButton,
} from "../meals/recipe-fields.ts";
import {
  RecipeLibrary,
  RecipeLibraryHeader,
  RecipeSearch,
  mealEditorId,
  mealLibraryTriggerId,
  recipeEditorTriggerId,
  recipeReaderTriggerId,
  searchRecipes,
} from "../meals/recipe-library.ts";
import { WeeklyGroceries } from "../meals/weekly-groceries.ts";
import { AppRoute, MealsRoute } from "../routes.ts";
import { MealsApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import "../meals/meals.css";
import "../meals/recipes.css";

export class RefreshMeals extends Command.Service<RefreshMeals>()("dinners/RefreshMeals", {
  invalidates: () => [ListDinnerDays, GetDinnerDay, ListMeals, GetMeal],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

export class SaveDinnerWrite extends Command.Service<SaveDinnerWrite>()("dinners/SaveDinnerWrite", {
  args: { write: MealWrite },
  success: Schema.Void,
  error: MealWriteError,
  invalidates: ({ write }) =>
    MealWrite.guards.Dinner(write)
      ? [ListDinnerDays, GetDinnerDay]
      : [ListMeals, GetMeal, ListDinnerDays, GetDinnerDay],
}) {
  static readonly layer = this.toLayer(
    Effect.map(MealsApi, (api) => ({ write }) => {
      const result = MealWrite.match(write, {
        Dinner: ({ date, payload }) =>
          api.dinners.set({ params: { date }, payload }).pipe(Effect.asVoid),
        Meal: ({ mealId, version, details }) =>
          (version === null
            ? api.meals.create({ payload: { id: mealId, ...details } })
            : api.meals.update({ params: { mealId }, payload: { version, ...details } })
          ).pipe(Effect.asVoid),
      });

      return result.pipe(
        Effect.timeout("10 seconds"),
        Effect.mapError((error) =>
          Schema.is(Conflict)(error)
            ? "conflict"
            : Schema.is(NotFound)(error)
              ? "missing"
              : "unconfirmed",
        ),
      );
    }),
  );
}

function saveCommand(write: typeof MealWrite.Type) {
  return SaveDinnerWrite.make({ write }).pipe(
    Command.match({
      onSuccess: () => Message.SavedDinnerWrite(),
      onFailure: (reason) => Message.FailedDinnerWrite({ reason }),
    }),
    Command.afterRefetch("2 seconds"),
  );
}

function canChangeDraft(attempt: typeof MealWriteAttempt.Type | null) {
  return attempt?.status !== "saving" && attempt?.status !== "unconfirmed";
}

function currentValue<A, E>(result: AsyncResult.AsyncResult<A, E>) {
  return AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined;
}

function currentResource<A, E>(result: AsyncResult.AsyncResult<A, E>) {
  return AsyncResult.isSuccess(result) && !result.waiting
    ? { value: result.value }
    : { unavailable: AsyncResult.isFailure(result) };
}

type Message = typeof Message.Type;

const focusMealPanel = HtmlCommand.focus(MealPanel, () => Component.noop);

/** Scrolls the dialog's content back to its top, under the title, as a focused heading did. */
const showMealPanelTop = HtmlCommand.scrollIntoView(MealPanel, () => Component.noop, {
  block: "start",
});

function dinnerEditorTriggerId(h: Html.H<Message>, date: string) {
  return h.id(`edit-dinner-${date}`);
}

function ingredientReviewTriggerId(h: Html.H<Message>, date: string) {
  return h.id(`review-ingredients-${date}`);
}

function mealWithIngredients(dinner: DinnerDay["dinner"]) {
  return dinner?.kind === "meal" && dinner.meal.ingredients.length > 0 ? dinner.meal : undefined;
}

function selectedRecipe(
  meals: ReadonlyArray<Meal>,
  days: ReadonlyArray<DinnerDay>,
  mealId: string,
) {
  const saved = meals.find(({ id }) => id === mealId);

  const dinner = days.find(
    ({ dinner }) => dinner?.kind === "meal" && dinner.meal.id === mealId,
  )?.dinner;

  return saved ?? (dinner?.kind === "meal" ? dinner.meal : undefined);
}

function ReloadableRead<A, E>(
  h: Html.H<Message>,
  result: AsyncResult.AsyncResult<A, E>,
  noun: string,
  render: (value: A) => View.Input<Message>,
) {
  const read = presentRead(result);

  if ("value" in read) return render(read.value);

  if (read.state === "loading") {
    return h.p.attr("role", "status").children(`Loading ${noun}…`);
  }

  const retry = Button(h, { label: "Retry", onPress: Message.ClickedReloadMeals() });

  return Alert(h, {
    tone: "danger",
    live: true,
    message: `Couldn’t load ${noun}.`,
    action: retry,
  });
}

function DinnerWeek(
  h: Html.H<Message>,
  days: ReadonlyArray<DinnerDay>,
  locale: string,
  today: string | null,
  selected: string | undefined,
) {
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });

  const monthDay = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    calendar: "gregory",
  });

  return h.div.children(
    h.ol
      .class("meals-week")
      .attr("role", "list")
      .children(
        days.map((day) => {
          const { date, dinner } = day;
          const triggerId = dinnerEditorTriggerId(h, date);
          const recipeTriggerId = h.id(`dinner-recipe-${date}`);
          const meal = mealWithIngredients(dinner);
          const label = calendarDateLabel(date, locale);
          const action = dinner === null ? "Add dinner" : "Edit dinner";
          const stamp = Date.parse(date);

          return h.li
            .key(date)
            .class("meals-day")
            .attr("data-highlighted", date === (selected ?? today) ? "" : undefined)
            .children(
              h.h3
                .attr("aria-label", label)
                .children(
                  h.time
                    .attrs({ datetime: date, "aria-current": date === today ? "date" : undefined })
                    .children(
                      h.span(weekday.format(stamp)),
                      h.span.class("meals-date").children(monthDay.format(stamp)),
                    ),
                ),
              h.p
                .class(dinner === null ? "meals-empty" : "meals-dinner")
                .children(dinnerTitle(dinner)),
              h.div.class("meals-day-actions").children(
                h.button
                  .class("editor-button meals-day-button")
                  .attrs({
                    id: triggerId,
                    "aria-label": `${action} for ${label}`,
                    "aria-haspopup": "dialog",
                    "aria-controls": mealEditorId(h),
                  })
                  .on("click", Message.OpenedDinnerEditor({ day, triggerId }))
                  .children(action),
                dinner?.kind === "meal" &&
                  h.button
                    .class("editor-button meals-day-button")
                    .attrs({
                      id: recipeTriggerId,
                      "aria-label": `View recipe for dinner on ${label}`,
                      "aria-haspopup": "dialog",
                      "aria-controls": mealEditorId(h),
                    })
                    .on(
                      "click",
                      Message.OpenedRecipe({ mealId: dinner.meal.id, triggerId: recipeTriggerId }),
                    )
                    .children("View recipe"),
                meal !== undefined &&
                  h.button
                    .class("editor-button meals-day-button")
                    .attrs({
                      id: ingredientReviewTriggerId(h, date),
                      "aria-label": `Add ingredients for ${label}`,
                      "aria-haspopup": "dialog",
                    })
                    .on("click", Message.OpenedIngredientReview({ date, meal }))
                    .children("Add ingredients"),
              ),
            );
        }),
      ),
  );
}

const mealToday = (now: string | null, timeZone: string) =>
  now === null
    ? null
    : Temporal.Instant.from(now).toZonedDateTimeISO(timeZone).toPlainDate().toString();

export const MealsPageNoDeps = Html.component({
  name: "MealsPage",
  props: Schema.Struct({ route: MealsRoute, timeZone: Schema.String }),
  model: Schema.Struct({
    locale: Schema.String,
    visible: Schema.Boolean,
    now: Schema.NullOr(UtcDateTime),
    draft: Schema.NullOr(MealDraft),
    recipeSearch: Schema.String,
    reading: Schema.NullOr(RecipeSelection),
    recipeConflict: Schema.NullOr(Meal),
    discarding: Schema.Boolean,
    ingredientReview: Schema.NullOr(DinnerIngredientReview),
    invalid: Schema.Boolean,
    attempt: Schema.NullOr(MealWriteAttempt),
  }),
  message: Message,
  restore: false,
  queries: {
    days: {
      query: ListDinnerDays,
      dropPrevious: true,
      args: ({ model, props }) => {
        const date = props.route.search.date ?? mealToday(model.now, props.timeZone);

        if (date === null) return undefined;

        const { from, to } = dinnerWeek(date);

        return { from, to };
      },
    },
    meals: { query: ListMeals, args: () => ({}) },
    currentDinner: {
      query: GetDinnerDay,
      dropPrevious: true,
      args: ({ model: { attempt } }) =>
        attempt?.status === "conflict" && MealWrite.guards.Dinner(attempt.write)
          ? { date: attempt.write.date }
          : undefined,
    },
    currentMeal: {
      query: GetMeal,
      dropPrevious: true,
      restore: false,
      args: ({ model: { draft, attempt } }) =>
        MealDraft.guards.Meal(draft) &&
        (draft.recipe.base !== null || attempt?.status === "conflict")
          ? { mealId: draft.mealId }
          : undefined,
      onChange: (result) => {
        const meal = currentValue(result);

        return meal === undefined ? undefined : Message.LoadedCurrentRecipe({ meal });
      },
    },
  },
}).make({
  init: () => {
    const { locale } = Intl.DateTimeFormat().resolvedOptions();

    return {
      locale,
      visible: false,
      now: null,
      draft: null,
      recipeSearch: "",
      reading: null,
      recipeConflict: null,
      discarding: false,
      ingredientReview: null,
      invalid: false,
      attempt: null,
    };
  },
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    SampledCalendarClock: ($, { now }) => $.evolve({ visible: true, now }),
    ReceivedDinnerChange: ($) => $.run(RefreshMeals.make({})),
    ClickedReloadMeals: ($) => $.run(RefreshMeals.make({})),
    PickedDinnerDate: ($, { date }) =>
      date === $.props.route.search.date
        ? $.model
        : $.run(
            Router.patchSearch(AppRoute, $.props.route, { date }, { history: "push" }).pipe(
              Command.asNoop,
            ),
          ),
    OpenedDinnerEditor: ($, { day, triggerId }) =>
      $.model.draft === null && $.model.ingredientReview === null && $.model.reading === null
        ? $.evolve({ draft: draftDinner(day, triggerId) })
        : $.model,
    OpenedIngredientReview: ($, { date, meal }) =>
      $.model.draft === null && $.model.ingredientReview === null && $.model.reading === null
        ? $.evolve({ ingredientReview: { date, meal } })
        : $.model,
    ClosedIngredientReview: ($) => $.evolve({ ingredientReview: null }),
    SearchedRecipes: ($, { search }) => $.evolve({ recipeSearch: search }),
    OpenedRecipe: ($, { mealId, triggerId }) =>
      $.model.draft === null && $.model.ingredientReview === null && $.model.reading === null
        ? $.evolve({ reading: { mealId, triggerId } })
        : $.model,
    OpenedRecipeEditor: ($) => {
      const { reading } = $.model;

      if (reading === null) return $.model;

      const meal = selectedRecipe(
        Option.getOrElse(AsyncResult.value($.queries.meals), () => []),
        Option.getOrElse(AsyncResult.value($.queries.days), () => []),
        reading.mealId,
      );

      return meal === undefined
        ? $.model
        : $.evolve({ reading: null, draft: draftMeal(meal.id, reading.triggerId, meal) })
            .run(focusMealPanel)
            .run(showMealPanelTop);
    },
    OpenedNewMeal: ($, { mealId, triggerId }) =>
      $.model.draft === null && $.model.ingredientReview === null && $.model.reading === null
        ? $.evolve({ draft: draftMeal(mealId, triggerId) })
        : $.model,
    OpenedMealEditor: ($, { meal, triggerId }) =>
      $.model.draft === null && $.model.ingredientReview === null && $.model.reading === null
        ? $.evolve({ draft: draftMeal(meal.id, triggerId, meal) })
        : $.model,
    LoadedCurrentRecipe: ($, { meal }) => {
      const { draft, attempt, recipeConflict } = $.model;

      return MealDraft.guards.Meal(draft) &&
        meal.id === draft.mealId &&
        meal.version !== recipeConflict?.version &&
        (draft.recipe.base === null
          ? attempt?.status === "conflict"
          : meal.version !== draft.recipe.base.version)
        ? $.evolve({ recipeConflict: meal })
        : $.model;
    },
    ChangedDinnerText: ($, { text }) => {
      const { draft, attempt, invalid } = $.model;

      if (!MealDraft.guards.Dinner(draft) || !canChangeDraft(attempt)) return $.model;

      const next = { ...draft, text };

      return $.evolve({ draft: next, invalid: invalid && writeDraft(next) === undefined });
    },
    PickedMeal: ($, { mealId }) => {
      const { draft, attempt } = $.model;

      return MealDraft.guards.Dinner(draft) && canChangeDraft(attempt)
        ? $.evolve({
            draft: { ...draft, mealId },
            invalid: false,
            attempt: attempt?.status === "missing" ? null : attempt,
          })
        : $.model;
    },
    EditedRecipe: ($, { edit }) => {
      const { draft, attempt, discarding, invalid } = $.model;

      if (!MealDraft.guards.Meal(draft) || discarding || !canChangeDraft(attempt)) return $.model;

      const recipe = editRecipe(draft.recipe, edit);

      const update = $.evolve({
        draft: { ...draft, recipe },
        invalid: invalid && validateRecipe(recipe).details === undefined,
      });

      if (RecipeEdit.guards.AddedStep(edit) && recipe !== draft.recipe) {
        return update.run(
          HtmlCommand.focus(cookingStepInput(draft.recipe.nextStepId), () => Component.noop),
        );
      }

      if (RecipeEdit.guards.MovedStep(edit) && recipe !== draft.recipe) {
        return update.run(
          HtmlCommand.focus(moveCookingStepButton(edit.id, edit.direction), () => Component.noop),
        );
      }

      if (RecipeEdit.guards.RemovedStep(edit)) {
        const index = draft.recipe.steps.findIndex(({ id }) => id === edit.id);
        const next = recipe.steps[index] ?? recipe.steps[index - 1];

        return update.run(
          next === undefined
            ? HtmlCommand.focus(AddCookingStep, () => Component.noop)
            : HtmlCommand.focus(cookingStepInput(next.id), () => Component.noop),
        );
      }

      return update;
    },
    CopiedRecipeDraft: ($, { mealId }) => {
      const { draft, attempt, discarding } = $.model;

      if (
        !MealDraft.guards.Meal(draft) ||
        discarding ||
        !(
          attempt?.status === "missing" ||
          (attempt?.status === "conflict" && draft.recipe.base === null)
        )
      ) {
        return $.model;
      }

      return $.evolve({
        draft: { ...draft, mealId, recipe: { ...draft.recipe, base: null } },
        attempt: null,
        recipeConflict: null,
      })
        .run(focusMealPanel)
        .run(showMealPanelTop);
    },
    SubmittedDinnerEditor: ($) => {
      const { draft, attempt, discarding, recipeConflict } = $.model;

      if (draft === null || discarding) return $.model;

      if (
        MealDraft.guards.Meal(draft) &&
        (attempt?.status === "conflict" || (attempt === null && recipeConflict !== null))
      )
        return $.run(HtmlCommand.focus(RecipeConflictPanel, () => Component.noop));

      if (attempt !== null && !(MealDraft.guards.Dinner(draft) && attempt.status === "missing"))
        return $.model;

      const write = writeDraft(draft);

      if (write === undefined) {
        return MealDraft.guards.Dinner(draft)
          ? $.evolve({ invalid: true }).run(HtmlCommand.focus(DinnerName, () => Component.noop))
          : $.evolve({ invalid: true }).run(
              focusInvalidRecipeField(draft.recipe, validateRecipe(draft.recipe)),
            );
      }

      const attemptToSave = {
        write,
        status: "saving" as const,
        ...(MealDraft.guards.Meal(draft) &&
          draft.recipe.base === null && { createDraft: draft.recipe }),
      };

      return $.evolve({ attempt: attemptToSave, invalid: false }).run(saveCommand(write));
    },
    ClickedClearDinner: ($) => {
      const { draft, attempt } = $.model;

      if (
        !MealDraft.guards.Dinner(draft) ||
        !draft.hasDinner ||
        (attempt !== null && attempt.status !== "missing")
      )
        return $.model;

      const write = MealWrite.Dinner({
        date: draft.date,
        payload: { version: draft.version, dinner: null },
      });

      return $.evolve({ attempt: { write, status: "saving" }, invalid: false }).run(
        saveCommand(write),
      );
    },
    RetriedDinnerWrite: ($) => {
      const { attempt, discarding } = $.model;

      if (attempt?.status !== "unconfirmed" || discarding) return $.model;

      return $.evolve({ attempt: { ...attempt, status: "saving", retried: true } }).run(
        saveCommand(attempt.write),
      );
    },
    FailedDinnerWrite: ($, { reason }) => {
      const { attempt, draft } = $.model;

      if (attempt?.status !== "saving") return $.model;

      const failed = $.evolve({ attempt: { ...attempt, status: reason } });

      if (reason !== "conflict")
        return failed.run(HtmlCommand.focus(MealWriteFailure, () => Component.noop));

      if (MealDraft.guards.Dinner(draft))
        return failed.run(HtmlCommand.focus(DinnerConflictPanel, () => Component.noop));

      return failed.run(HtmlCommand.focus(RecipeConflictPanel, () => Component.noop));
    },
    SavedDinnerWrite: ($) =>
      $.evolve({ draft: null, attempt: null, invalid: false, recipeConflict: null }),
    ReviewedDinnerConflict: ($, { version }) => {
      const { draft, attempt } = $.model;

      if (!MealDraft.guards.Dinner(draft) || attempt?.status !== "conflict") return $.model;

      const day = currentValue($.queries.currentDinner);

      return day?.date === draft.date && day.version === version
        ? $.evolve({ draft: { ...draft, version, hasDinner: day.dinner !== null }, attempt: null })
        : $.model;
    },
    ReviewedRecipeChange: ($, { version, keepEdits }) => {
      const { draft, attempt, discarding, recipeConflict: meal } = $.model;

      if (
        !MealDraft.guards.Meal(draft) ||
        discarding ||
        meal?.id !== draft.mealId ||
        meal.version !== version ||
        (attempt !== null && attempt.status !== "conflict") ||
        (draft.recipe.base === null && !(attempt?.retried && attempt.createDraft))
      )
        return $.model;

      const recipe = rebaseRecipe(draft.recipe, meal, keepEdits, attempt?.createDraft);

      return $.evolve({
        draft: { ...draft, recipe },
        attempt: null,
        recipeConflict: null,
        invalid: $.model.invalid && validateRecipe(recipe).details === undefined,
      })
        .run(focusMealPanel)
        .run(showMealPanelTop);
    },
    KeptRecipeDraft: ($) =>
      $.evolve({ discarding: false }).run(focusMealPanel).run(showMealPanelTop),
    DiscardedRecipeDraft: ($) =>
      $.model.discarding
        ? $.evolve({
            draft: null,
            attempt: null,
            invalid: false,
            discarding: false,
            recipeConflict: null,
          })
        : $.model,
    ClosedDinnerEditor: ($) => {
      const { draft, attempt, discarding } = $.model;

      if (attempt?.status === "saving") return $.model;

      if (discarding)
        return $.evolve({ discarding: false }).run(focusMealPanel).run(showMealPanelTop);

      if (
        MealDraft.guards.Meal(draft) &&
        (recipeHasChanges(draft.recipe) || attempt?.status === "unconfirmed")
      ) {
        return $.evolve({ discarding: true }).run(
          HtmlCommand.focus(KeepRecipeDraft, () => Component.noop),
        );
      }

      return $.evolve({
        draft: null,
        reading: null,
        attempt: null,
        invalid: false,
        recipeConflict: null,
      });
    },
  },
  subscriptions: ({ model }) => [
    visibleCalendarClock,
    model.visible &&
      Subscription.make(
        "dinner-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedDinnerChange())),
      ),
  ],
  head: () => [Head.title("Meals · fridgedoor")],
  view: (
    h,
    {
      now,
      locale,
      draft,
      ingredientReview,
      attempt,
      invalid,
      discarding,
      reading,
      recipeSearch,
      recipeConflict,
    },
  ) => {
    const { date: selected, density } = h.props.route.search;
    const { days, meals, currentDinner, currentMeal } = h.queries;

    const today = mealToday(now, h.props.timeZone);
    const date = selected ?? today;
    const week = date === null ? undefined : dinnerWeek(date);

    const savedMeals = shownReadValue(meals);
    const savedDays = shownReadValue(days);

    const mealList = (savedMeals ?? []).toSorted((a, b) => a.name.localeCompare(b.name, locale));

    const addTrigger = mealLibraryTriggerId(h);
    const matches = searchRecipes(mealList, recipeSearch, locale);
    const activeMealId = MealDraft.guards.Meal(draft) ? draft.mealId : reading?.mealId;
    const openTrigger = draft?.triggerId ?? reading?.triggerId;

    const editorTrigger =
      activeMealId !== undefined &&
      (openTrigger === recipeReaderTriggerId(h, activeMealId) ||
        openTrigger === recipeEditorTriggerId(h, activeMealId)) &&
      !matches.some(({ id }) => id === activeMealId)
        ? addTrigger
        : openTrigger;

    const reviewDay =
      ingredientReview !== null
        ? savedDays?.find(({ date }) => date === ingredientReview.date)
        : undefined;

    const reviewTrigger =
      reviewDay === undefined
        ? addTrigger
        : mealWithIngredients(reviewDay.dinner) === undefined
          ? dinnerEditorTriggerId(h, reviewDay.date)
          : ingredientReviewTriggerId(h, reviewDay.date);

    const header = PageHeader(h, { title: "Meals" });

    return h.div
      .class("meals-page")
      .attr("data-density", density)
      .children(
        reportReadOutage(h, [days, meals]),
        header,
        h.section
          .class("meals-plan")
          .attr("aria-label", "Dinner plan")
          .children(
            week !== undefined &&
              h.div.class("meals-week-header").children(
                DateNavigator(h, {
                  label: calendarPeriodLabel(week.from, 7, locale),
                  previousLabel: "Previous week",
                  nextLabel: "Next week",
                  previousDisabled: week.period.index === 0,
                  nextDisabled: week.period.index === week.period.max,
                  todayDisabled: today === null || selected === undefined,
                  onPrevious: Message.PickedDinnerDate({
                    date: week.period.dateIn(Math.max(0, week.period.index - 1)),
                  }),
                  onNext: Message.PickedDinnerDate({
                    date: week.period.dateIn(Math.min(week.period.max, week.period.index + 1)),
                  }),
                  onToday: Message.PickedDinnerDate({}),
                }),
                WeeklyGroceries(h, {
                  props: {
                    start: week.from,
                    locale,
                    view: h.props.route.search.view,
                    density: density ?? "standard",
                  },
                }),
              ),
            ReloadableRead(h, days, "dinner plan", (value) =>
              DinnerWeek(h, value, locale, today, selected),
            ),
          ),
        h.section
          .class("meals-library-panel")
          .attr("aria-labelledby", h.id("meals-library-heading"))
          .children(
            RecipeLibraryHeader(h),
            RecipeSearch(h, recipeSearch),
            ReloadableRead(h, meals, "saved meals", () => undefined),
            savedMeals !== undefined && RecipeLibrary(h, matches, mealList.length, locale),
          ),
        MealEditor(h, {
          draft,
          attempt,
          invalid,
          discarding,
          meals: mealList,
          locale,
          triggerId: editorTrigger,
          reading:
            reading === null
              ? null
              : {
                  meal: selectedRecipe(mealList, savedDays ?? [], reading.mealId),
                },
          currentDinner: currentResource(currentDinner),
          currentMeal:
            recipeConflict === null
              ? { unavailable: AsyncResult.isFailure(currentMeal) }
              : { value: recipeConflict },
          mealChanged: attempt === null && recipeConflict !== null,
        }),
        ingredientReview !== null &&
          IngredientReview(h, {
            props: {
              initialMeal: ingredientReview.meal,
              triggerId: reviewTrigger,
              view: h.props.route.search.view,
              density: density ?? "standard",
            },
            onEmit: {
              AddedIngredients: () => undefined,
              Closed: () => Message.ClosedIngredientReview(),
            },
          }),
      );
  },
});

export const MealsPage = MealsPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListDinnerDays.layer,
      GetDinnerDay.layer,
      ListMeals.layer,
      GetMeal.layer,
      SaveDinnerWrite.layer,
      RefreshMeals.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide(MealsApi.layer)),
  ),
);
