import { KeepPanelFocus } from "#components/keep-panel-focus";
import { readWaiting } from "#api/queries/retry-failed-read";
import { RecipePage, RecipeReturn } from "#meals/components/recipe-page";
import { Row } from "#components/ui/row";
import { chevronLeft } from "#components/ui/icons/chevron-left";
import { ellipsis } from "#components/ui/icons/ellipsis";
import { pencil } from "#components/ui/icons/pencil";
import { plus } from "#components/ui/icons/plus";
import { shoppingCart } from "#components/ui/icons/shopping-cart";
import { Menu, type MenuAction } from "#components/ui/menu";
import { Skeleton } from "#components/ui/skeleton";
import { HiddenText } from "#components/ui/hidden-text";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { presentRead, shownReadValue } from "#domain/api/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { UtcDateTime } from "@fridgedoor/calendar/model";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Meal, type DinnerDay } from "@fridgedoor/domain/dinners";
import { GetDinnerDay } from "#meals/queries/get-dinner-day";
import { GetMeal } from "#meals/queries/get-meal";
import { ListDinnerDays } from "#meals/queries/list-dinner-days";
import { ListMeals } from "#meals/queries/list-meals";
import { DateNavigator } from "#components/date-navigator";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { PageHeader } from "#components/ui/page-header";
import { Effect, Layer, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, Subscription, View } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { visibleCalendarClock } from "#components/calendar-clock";
import { calendarDateLabel, calendarPeriodLabel } from "#domain/calendars/day-range";
import {
  RecipeEdit,
  editRecipe,
  rebaseRecipe,
  recipeHasChanges,
  validateRecipe,
} from "#domain/meals/recipe-draft";
import { IngredientReview } from "#meals/components/ingredient-review";
import {
  DinnerIngredientReview,
  MealDraft,
  MealWrite,
  MealWriteAttempt,
  MealWriteError,
  MealsMessage as Message,
  dinnerTitle,
  dinnerWeek,
  draftDinner,
  draftMeal,
  writeDraft,
} from "#meals/components/meal-draft";
import {
  DinnerConflictPanel,
  DinnerName,
  MealEditor,
  MealPanel,
  MealWriteFailure,
  RecipeConflictPanel,
} from "#meals/components/meal-editor";
import {
  AddCookingStep,
  cookingStepInput,
  focusInvalidRecipeField,
  moveCookingStepButton,
} from "#meals/components/recipe-fields";
import {
  KeepLibraryPosition,
  RecipeLibrary,
  RecipeLibraryHeader,
  RecipeSearch,
  mealEditorId,
  mealLibraryTriggerId,
  recipeEditorTriggerId,
  searchRecipes,
} from "#meals/components/recipe-library";
import { WeeklyGroceries } from "#meals/components/weekly-groceries";
import { AppRoute, MealsRoute } from "#routes";
import { MealsApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import "../meals/components/meals.css";
import "../meals/components/recipes.css";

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

const closedEditor = {
  draft: null,
  attempt: null,
  invalid: false,
  recipeConflict: null,
  discarding: false,
};

const focusMealPanel = HtmlCommand.focus(MealPanel, () => Component.noop);

const showMealPanelTop = HtmlCommand.scrollIntoView(MealPanel, () => Component.noop, {
  block: "start",
});

function dinnerEditorTriggerId(h: Html.H<Message>, { date, dinner }: DinnerDay) {
  return h.id(dinner?.kind === "meal" ? `dinner-menu-${date}` : `edit-dinner-${date}`);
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
    return Text(h, { element: h.p.attr("role", "status"), children: [`Loading ${noun}…`] });
  }

  const retry = Button(h, {
    label: "Try again",
    accessibleLabel: `Try again to load the ${noun}`,
    onPress: Message.ClickedReloadMeals(),
  });

  return Alert(h, {
    tone: "danger",
    live: true,
    message: `Couldn’t load ${noun}.`,
    action: retry,
  });
}

function DinnerActions(
  h: Html.H<Message>,
  day: DinnerDay,
  label: string,
  menu: string | null,
  recipeHref: (id: string) => string,
) {
  const { date, dinner } = day;
  const triggerId = dinnerEditorTriggerId(h, day);
  const edit = Message.OpenedDinnerEditor({ day, triggerId });

  if (dinner === null) {
    return Button(h, {
      iconOnly: true,
      id: triggerId,
      icon: plus,
      label: `Add dinner for ${label}`,
      opensDialog: true,
      controls: mealEditorId(h),
      onPress: edit,
    });
  }

  if (dinner.kind === "text") {
    return Button(h, {
      id: triggerId,
      label: "Edit dinner",
      accessibleLabel: `Edit dinner for ${label}`,
      opensDialog: true,
      controls: mealEditorId(h),
      onPress: edit,
    });
  }

  const { meal } = dinner;
  const recipeId = h.id(`dinner-recipe-${date}`);
  const identity = JSON.stringify([date, day.version, meal.id, meal.version]);

  const actions: Array<MenuAction<Message>> = [
    { key: `edit:${identity}`, label: "Edit dinner", icon: pencil, onPress: edit },
  ];

  if (meal.ingredients.length > 0) {
    actions.push({
      key: `ingredients:${identity}`,
      label: "Add ingredients",
      icon: shoppingCart,
      onPress: Message.OpenedIngredientReview({ date, meal }),
    });
  }

  return [
    Button(h, {
      id: recipeId,
      label: "View recipe",
      accessibleLabel: `View recipe for dinner on ${label}`,
      href: recipeHref(meal.id),
    }),
    Menu(h, {
      id: h.id(`dinner-actions-${date}`),
      open: menu === identity,
      onOpen: Message.ChangedDinnerMenu({ menu: identity }),
      onClose: Message.ChangedDinnerMenu({ menu: null }),
      align: "end",
      trigger: (part) =>
        Button(h, {
          iconOnly: true,
          id: triggerId,
          label: `Dinner actions for ${label}`,
          icon: ellipsis,
          part,
        }),
      items: actions,
    }),
  ];
}

function DinnerWeek(
  h: Html.H<Message>,
  days: ReadonlyArray<DinnerDay> | { readonly from: string },
  locale: string,
  today: string | null,
  selected: string | undefined,
  menu: string | null,
  recipeHref: (id: string) => string,
) {
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });

  const monthDay = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    calendar: "gregory",
  });

  const pending = "from" in days;

  const rows = pending
    ? Array.from({ length: 7 }, (_, offset) => ({
        date: Temporal.PlainDate.from(days.from).add({ days: offset }).toString(),
      }))
    : days;

  return h.ol
    .class("meals-week")
    .attr("role", "list")
    .attr("aria-hidden", pending ? "true" : undefined)
    .children(
      rows.map((day) => {
        const { date } = day;
        const label = calendarDateLabel(date, locale);
        const stamp = Date.parse(date);

        return h.li
          .key(date)
          .class("meals-day")
          .attr("data-planned", "dinner" in day && day.dinner !== null ? "" : undefined)
          .attr("data-highlighted", date === (selected ?? today) ? "" : undefined)
          .children(
            Text(h, {
              element: h.h3.attr("aria-label", label),
              strong: true,
              children: [
                Stack(h, {
                  element: h.time.attrs({
                    datetime: date,
                    "aria-current": date === today ? "date" : undefined,
                  }),
                  gap: "xsmall",
                  children: [
                    weekday.format(stamp),
                    Text(h, {
                      element: h.span,
                      size: "caption",
                      tone: "muted",
                      numbers: true,
                      children: [monthDay.format(stamp)],
                    }),
                  ],
                }),
              ],
            }),
            !("dinner" in day)
              ? h.div
                  .class("meals-loading-title")
                  .children(
                    h.div
                      .class("meals-title-measure")
                      .children(Text(h, { children: [dinnerTitle(null)] })),
                    h.div
                      .class("meals-title-stand-in")
                      .children(Skeleton(h, { kind: "text", count: 1, label: "Loading dinner" })),
                  )
              : h.div.class("meals-dinner").children(
                  Text(h, {
                    strong: day.dinner !== null,
                    tone: day.dinner === null ? "muted" : "ink",
                    children: [dinnerTitle(day.dinner)],
                  }),
                ),
            h.div
              .class("meals-day-actions")
              .children("dinner" in day && DinnerActions(h, day, label, menu, recipeHref)),
          );
      }),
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
    recipeConflict: Schema.NullOr(Meal),
    discarding: Schema.Boolean,
    menu: Schema.NullOr(Schema.String),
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
      recipeConflict: null,
      discarding: false,
      menu: null,
      ingredientReview: null,
      invalid: false,
      attempt: null,
    };
  },
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    SampledCalendarClock: ($, { now }) => $.evolve({ visible: true, now }),
    ReceivedDinnerChange: ($) => $.run(RefreshMeals.make({})),
    ChangedDinnerMenu: ($, { menu }) => $.evolve({ menu }),
    ClickedReloadMeals: ($) => $.run(RefreshMeals.make({})),
    PickedDinnerDate: ($, { date }) =>
      date === $.props.route.search.date
        ? $.model
        : $.evolve({ menu: null }).run(
            Router.patchSearch(AppRoute, $.props.route, { date }, { history: "push" }).pipe(
              Command.asNoop,
            ),
          ),
    OpenedDinnerEditor: ($, { day, triggerId }) =>
      $.model.draft === null && $.model.ingredientReview === null
        ? $.evolve({ draft: draftDinner(day, triggerId) })
        : $.model,
    OpenedIngredientReview: ($, { date, meal }) =>
      $.model.draft === null && $.model.ingredientReview === null
        ? $.evolve({ ingredientReview: { date, meal } })
        : $.model,
    ClosedIngredientReview: ($) => $.evolve({ ingredientReview: null }),
    SearchedRecipes: ($, { search }) => $.evolve({ recipeSearch: search }),
    OpenedNewMeal: ($, { mealId, triggerId }) =>
      $.model.draft === null && $.model.ingredientReview === null
        ? $.evolve({ draft: draftMeal(mealId, triggerId) })
        : $.model,
    OpenedMealEditor: ($, { meal, triggerId }) =>
      $.model.draft === null && $.model.ingredientReview === null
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

      if ($.model.discarding || !MealDraft.guards.Dinner(draft) || !canChangeDraft(attempt))
        return $.model;

      const next = { ...draft, text };

      return $.evolve({ draft: next, invalid: invalid && writeDraft(next) === undefined });
    },
    PickedMeal: ($, { mealId }) => {
      const { draft, attempt } = $.model;

      return !$.model.discarding && MealDraft.guards.Dinner(draft) && canChangeDraft(attempt)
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
        const step = cookingStepInput(draft.recipe.nextStepId);

        return update
          .run(HtmlCommand.focus(step, () => Component.noop))
          .run(HtmlCommand.scrollIntoView(step, () => Component.noop, { block: "center" }));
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
        $.model.discarding ||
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
    SavedDinnerWrite: ($) => $.evolve(closedEditor),
    ReviewedDinnerConflict: ($, { version }) => {
      const { draft, attempt } = $.model;

      if ($.model.discarding || !MealDraft.guards.Dinner(draft) || attempt?.status !== "conflict")
        return $.model;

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
    KeptMealDraft: ($) => $.evolve({ discarding: false }),
    DiscardedMealDraft: ($) => ($.model.discarding ? $.evolve(closedEditor) : $.model),
    CancelledMealDraft: ($) =>
      !$.model.discarding && canChangeDraft($.model.attempt) ? $.evolve(closedEditor) : $.model,
    ClosedDinnerEditor: ($) => {
      const { draft, attempt, discarding } = $.model;

      if (draft === null || discarding || attempt?.status === "saving") return $.model;

      const changed = MealDraft.guards.Meal(draft)
        ? recipeHasChanges(draft.recipe)
        : draft.text !== draft.originalText || draft.mealId !== draft.originalMealId;

      return changed || attempt?.status === "unconfirmed"
        ? $.evolve({ discarding: true })
        : $.evolve(closedEditor);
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
  head: ({ props, queries }) => {
    const { recipe } = props.route.search;

    const title =
      recipe === undefined
        ? "Meals"
        : (shownReadValue(queries.meals)?.find((meal) => meal.id === recipe)?.name ?? "Recipe");

    return [Head.title(`${title} · fridgedoor`)];
  },
  view: (
    h,
    {
      now,
      locale,
      draft,
      ingredientReview,
      menu,
      attempt,
      invalid,
      discarding,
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
    const planState = presentRead(days).state;

    const mealList = (savedMeals ?? []).toSorted((a, b) => a.name.localeCompare(b.name, locale));

    const addTrigger = mealLibraryTriggerId(h);
    const matches = searchRecipes(mealList, recipeSearch, locale);
    const activeMealId = MealDraft.guards.Meal(draft) ? draft.mealId : undefined;
    const openTrigger = draft?.triggerId;

    const editingDay = MealDraft.guards.Dinner(draft)
      ? savedDays?.find(({ date }) => date === draft.date)
      : undefined;

    const editorTrigger =
      editingDay !== undefined
        ? dinnerEditorTriggerId(h, editingDay)
        : activeMealId !== undefined &&
            openTrigger === recipeEditorTriggerId(h, activeMealId) &&
            !matches.some(({ id }) => id === activeMealId)
          ? addTrigger
          : openTrigger;

    const reviewDay =
      ingredientReview !== null
        ? savedDays?.find(({ date }) => date === ingredientReview.date)
        : undefined;

    const reviewTrigger =
      reviewDay === undefined ? addTrigger : dinnerEditorTriggerId(h, reviewDay);

    const { recipe } = h.props.route.search;

    const recipeHref = (id?: string) =>
      AppRoute.Meals.href({ search: { ...h.props.route.search, recipe: id } });

    const page = h.div
      .class("meals-page")
      .attr("data-density", density)
      .onMount(
        RecipeReturn({
          week: week?.from ?? null,
          search: recipeSearch,
          recipe: recipe ?? null,
          ready:
            recipe === undefined &&
            presentRead(meals).state !== "loading" &&
            planState !== "loading",
        }),
      );

    const editor = MealEditor(h, {
      draft,
      attempt,
      invalid,
      discarding,
      meals: mealList,
      locale,
      triggerId: recipe === undefined ? editorTrigger : openTrigger,
      currentDinner: currentResource(currentDinner),
      currentMeal:
        recipeConflict === null
          ? { unavailable: AsyncResult.isFailure(currentMeal) }
          : { value: recipeConflict },
      mealChanged: attempt === null && recipeConflict !== null,
    });

    if (recipe !== undefined) {
      const meal = savedMeals?.find(({ id }) => id === recipe);
      const state = presentRead(meals).state;
      const heading = h.id("recipe-title");

      const retry =
        state === "retained" &&
        Button(h, {
          label: "Try again",
          accessibleLabel: "Try again to load the recipe",
          pending: readWaiting(meals),
          onPress: Message.ClickedReloadMeals(),
        });

      return page.children(
        reportReadOutage(h, [meals]),
        Row(h, {
          children: [Button(h, { label: "Meals", icon: chevronLeft, href: recipeHref() })],
        }),
        Stack(h, {
          element: h.section.attr("aria-label", "Recipe").onMount(
            KeepPanelFocus({
              controls: [state, String(meal !== undefined)],
              fallbackId: heading,
            }),
          ),
          children: [
            meal === undefined && PageHeader(h, { id: heading, title: "Recipe" }),
            ReloadableRead(h, meals, "recipe", () => undefined),
            retry &&
              Row(h, { children: [Text(h, { children: ["Showing the saved recipe."] }), retry] }),
            savedMeals !== undefined && RecipePage(h, meal, locale, heading),
          ],
        }),
        editor,
      );
    }

    const header = PageHeader(h, {
      title: "Meals",
      actions: [
        week !== undefined &&
          View.build(h.div.class("meals-groceries"), [
            WeeklyGroceries(h, {
              props: {
                start: week.from,
                locale,
                empty: savedDays?.every((day) => day.dinner === null) === true,
                view: h.props.route.search.view,
                density: density ?? "standard",
              },
            }),
          ]),
      ],
    });

    return page.children(
      reportReadOutage(h, [days, meals]),
      header,
      Stack(h, {
        element: h.section
          .attr("aria-label", "Dinner plan")
          .attr("tabindex", "-1")
          .onMount(KeepPanelFocus({ controls: [planState] })),
        children: [
          week !== undefined &&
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
          week !== undefined && planState === "loading"
            ? [
                HiddenText(h, {
                  element: h.p.attr("role", "status"),
                  children: ["Loading dinner plan…"],
                }),
                DinnerWeek(h, week, locale, today, selected, menu, recipeHref),
              ]
            : ReloadableRead(h, days, "dinner plan", (value) =>
                DinnerWeek(h, value, locale, today, selected, menu, recipeHref),
              ),
        ],
      }),
      week !== undefined &&
        Stack(h, {
          element: h.section
            .attr("data-meals-library", "")
            .onMount(KeepLibraryPosition({ plan: planState }))
            .attr("aria-labelledby", h.id("meals-library-heading")),
          children: [
            RecipeLibraryHeader(h),
            RecipeSearch(h, recipeSearch),
            ReloadableRead(h, meals, "saved meals", () => undefined),
            savedMeals !== undefined &&
              RecipeLibrary(h, matches, mealList.length, locale, recipeHref),
          ],
        }),
      editor,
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
