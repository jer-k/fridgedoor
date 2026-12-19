import { DateString } from "@fridgedoor/calendar/model";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import type { DinnerDay, Meal } from "@fridgedoor/domain/dinners";
import { GetDinnerDay, GetMeal, ListDinnerDays, ListMeals } from "#queries/dinners";
import { DateNavigator } from "#components/date-navigator";
import { SectionHeader } from "#components/section-header";
import { Effect, Layer, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, Subscription, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { visibleCalendarClock } from "../components/calendar-clock.ts";
import { calendarDateLabel, calendarPeriodLabel } from "#domain/day-range";
import { IngredientReview } from "../meals/ingredient-review.ts";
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
} from "../meals/meal-draft.ts";
import { MealEditor, mealEditorId } from "../meals/meal-editor.ts";
import { WeeklyGroceries } from "../meals/weekly-groceries.ts";
import { AppRoute, MealsRoute } from "../routes.ts";
import { MealsApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import "../meals/meals.css";

class RefreshMeals extends Command.Service<RefreshMeals>()("dinners/RefreshMeals", {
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

function canWrite(attempt: typeof MealWriteAttempt.Type | null) {
  return attempt === null || attempt.status === "missing";
}

function canChangeDraft(attempt: typeof MealWriteAttempt.Type | null) {
  return attempt?.status !== "saving" && attempt?.status !== "unconfirmed";
}

function currentValue<A, E>(result: AsyncResult.AsyncResult<A, E>) {
  return AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined;
}

type Message = typeof Message.Type;

function dinnerEditorTriggerId(h: Html.H<Message>, date: string) {
  return h.id(`edit-dinner-${date}`);
}

function ingredientReviewTriggerId(h: Html.H<Message>, date: string) {
  return h.id(`review-ingredients-${date}`);
}

function mealWithIngredients(dinner: DinnerDay["dinner"]) {
  return dinner?.kind === "meal" && dinner.meal.ingredients.length > 0 ? dinner.meal : undefined;
}

function ReloadableRead<A, E>(
  h: Html.H<Message>,
  result: AsyncResult.AsyncResult<A, E>,
  noun: string,
  render: (value: A) => View.Content<Message>,
) {
  return AsyncResult.match(result, {
    onInitial: () => h.p.attr("role", "status").children(`Loading ${noun}…`),
    onSuccess: ({ value }) => render(value),
    onFailure: () =>
      h.div
        .class("meals-read-error")
        .children(
          h.p.attr("role", "alert").children(`Couldn’t load ${noun}.`),
          h.button
            .class("editor-button")
            .on("click", Message.ClickedReloadMeals())
            .children("Retry"),
        ),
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

function MealLibrary(h: Html.H<Message>, meals: ReadonlyArray<Meal>) {
  return h.div.children(
    meals.length === 0
      ? h.p.class("meals-empty").children("No saved meals yet.")
      : h.ul
          .class("meal-library")
          .attr("role", "list")
          .children(
            meals.map((meal) => {
              const triggerId = h.id(`edit-meal-${meal.id}`);

              return h.li.key(meal.id).children(
                h.h3(meal.name),
                h.button
                  .class("editor-button")
                  .attrs({
                    id: triggerId,
                    "aria-label": `Edit meal ${meal.name}`,
                    "aria-haspopup": "dialog",
                    "aria-controls": mealEditorId(h),
                  })
                  .on("click", Message.OpenedMealEditor({ meal, triggerId }))
                  .children("Edit meal"),
              );
            }),
          ),
  );
}

export const MealsPageNoDeps = Html.component({
  name: "MealsPage",
  props: Schema.Struct({ route: MealsRoute }),
  model: Schema.Struct({
    timeZone: Schema.String,
    locale: Schema.String,
    visible: Schema.Boolean,
    today: Schema.NullOr(DateString),
    draft: Schema.NullOr(MealDraft),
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
        const date = props.route.search.date ?? model.today;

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
      args: ({ model: { attempt } }) =>
        attempt?.status === "conflict" && MealWrite.guards.Meal(attempt.write)
          ? { mealId: attempt.write.mealId }
          : undefined,
    },
  },
}).make({
  init: () => {
    const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();

    return {
      locale,
      timeZone,
      visible: false,
      today: null,
      draft: null,
      ingredientReview: null,
      invalid: false,
      attempt: null,
    };
  },
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    SampledCalendarClock: ($, { now }) =>
      $.evolve({
        visible: true,
        today: Temporal.Instant.from(now)
          .toZonedDateTimeISO($.model.timeZone)
          .toPlainDate()
          .toString(),
      }),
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
      $.model.draft === null && $.model.ingredientReview === null
        ? $.evolve({ draft: draftDinner(day, triggerId) })
        : $.model,
    OpenedIngredientReview: ($, { date, meal }) =>
      $.model.draft === null && $.model.ingredientReview === null
        ? $.evolve({ ingredientReview: { date, meal } })
        : $.model,
    ClosedIngredientReview: ($) => $.evolve({ ingredientReview: null }),
    OpenedNewMeal: ($, { mealId, triggerId }) =>
      $.model.draft === null && $.model.ingredientReview === null
        ? $.evolve({ draft: draftMeal(mealId, triggerId) })
        : $.model,
    OpenedMealEditor: ($, { meal, triggerId }) =>
      $.model.draft === null && $.model.ingredientReview === null
        ? $.evolve({ draft: draftMeal(meal.id, triggerId, meal) })
        : $.model,
    ChangedDinnerText: ($, { text }) => {
      const { draft, attempt } = $.model;

      return draft?._tag === "Dinner" && canChangeDraft(attempt)
        ? $.evolve({ draft: { ...draft, text }, invalid: false })
        : $.model;
    },
    PickedMeal: ($, { mealId }) => {
      const { draft, attempt } = $.model;

      return draft?._tag === "Dinner" && canChangeDraft(attempt)
        ? $.evolve({
            draft: { ...draft, mealId },
            invalid: false,
            attempt: attempt?.status === "missing" ? null : attempt,
          })
        : $.model;
    },
    ChangedMealName: ($, { name }) => {
      const { draft, attempt } = $.model;

      return draft?._tag === "Meal" && canChangeDraft(attempt)
        ? $.evolve({ draft: { ...draft, name }, invalid: false })
        : $.model;
    },
    ChangedIngredients: ($, { ingredientText }) => {
      const { draft, attempt } = $.model;

      return draft?._tag === "Meal" && canChangeDraft(attempt)
        ? $.evolve({ draft: { ...draft, ingredientText }, invalid: false })
        : $.model;
    },
    SubmittedDinnerEditor: ($) => {
      const { draft, attempt } = $.model;

      if (draft === null || !canWrite(attempt)) return $.model;

      const write = writeDraft(draft);

      return write === undefined
        ? $.evolve({ invalid: true })
        : $.evolve({ attempt: { write, status: "saving" }, invalid: false }).run(
            saveCommand(write),
          );
    },
    ClickedClearDinner: ($) => {
      const { draft, attempt } = $.model;

      if (draft?._tag !== "Dinner" || !draft.hasDinner || !canWrite(attempt)) return $.model;

      const write = MealWrite.Dinner({
        date: draft.date,
        payload: { version: draft.version, dinner: null },
      });

      return $.evolve({ attempt: { write, status: "saving" }, invalid: false }).run(
        saveCommand(write),
      );
    },
    RetriedDinnerWrite: ($) => {
      const { attempt } = $.model;

      if (attempt?.status !== "unconfirmed") return $.model;

      return $.evolve({ attempt: { ...attempt, status: "saving" } }).run(
        saveCommand(attempt.write),
      );
    },
    FailedDinnerWrite: ($, { reason }) => {
      const { attempt } = $.model;

      return attempt?.status === "saving"
        ? $.evolve({ attempt: { ...attempt, status: reason } })
        : $.model;
    },
    SavedDinnerWrite: ($) => $.evolve({ draft: null, attempt: null, invalid: false }),
    ReviewedDinnerConflict: ($, { version }) => {
      const { draft, attempt } = $.model;

      if (draft === null || attempt?.status !== "conflict") return $.model;

      if (MealDraft.guards.Dinner(draft)) {
        const day = currentValue($.queries.currentDinner);

        return day?.date === draft.date && day.version === version
          ? $.evolve({
              draft: { ...draft, version, hasDinner: day.dinner !== null },
              attempt: null,
            })
          : $.model;
      }

      const meal = currentValue($.queries.currentMeal);

      return meal?.id === draft.mealId && meal.version === version
        ? $.evolve({ draft: { ...draft, version }, attempt: null })
        : $.model;
    },
    ClosedDinnerEditor: ($) =>
      $.model.attempt?.status === "saving"
        ? $.model
        : $.evolve({ draft: null, attempt: null, invalid: false }),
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
  view: (h, { today, locale, draft, ingredientReview, attempt, invalid }) => {
    const { date: selected, density } = h.props.route.search;
    const { days, meals, currentDinner, currentMeal } = h.queries;

    const date = selected ?? today;
    const week = date === null ? undefined : dinnerWeek(date);

    const mealList = Option.getOrElse(AsyncResult.value(meals), () => []).toSorted((a, b) =>
      a.name.localeCompare(b.name, locale),
    );

    const current: AsyncResult.AsyncResult<DinnerDay | Meal, unknown> = MealDraft.guards.Dinner(
      draft,
    )
      ? currentDinner
      : currentMeal;

    const currentResource =
      AsyncResult.isSuccess<DinnerDay | Meal, unknown>(current) && !current.waiting
        ? { value: current.value }
        : {
            unavailable:
              AsyncResult.isFailure<DinnerDay | Meal, unknown>(current) && !current.waiting,
          };

    const addTrigger = h.id("new-meal");

    const reviewDay =
      ingredientReview !== null && AsyncResult.isSuccess(days)
        ? days.value.find(({ date }) => date === ingredientReview.date)
        : undefined;

    const reviewTrigger =
      reviewDay === undefined
        ? addTrigger
        : mealWithIngredients(reviewDay.dinner) === undefined
          ? dinnerEditorTriggerId(h, reviewDay.date)
          : ingredientReviewTriggerId(h, reviewDay.date);

    return h.div
      .class("meals-page")
      .attr("data-density", density)
      .children(
        SectionHeader(h, { level: 1, title: "Meals" }),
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
            SectionHeader(h, {
              level: 2,
              title: "Saved meals",
              headingId: h.id("meals-library-heading"),
              action: h.button
                .class("editor-button editor-primary")
                .attrs({
                  id: addTrigger,
                  "aria-haspopup": "dialog",
                  "aria-controls": mealEditorId(h),
                })
                .on("click", () =>
                  Message.OpenedNewMeal({
                    mealId: `meal-${crypto.getRandomValues(new Uint32Array(4)).join("-")}`,
                    triggerId: addTrigger,
                  }),
                )
                .children("New meal"),
            }),
            ReloadableRead(h, meals, "saved meals", () => MealLibrary(h, mealList)),
          ),
        MealEditor(h, draft, attempt, invalid, mealList, currentResource, locale, density),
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
