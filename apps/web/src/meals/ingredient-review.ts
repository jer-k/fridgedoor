import { readWaiting } from "#queries/retry-failed-read";
import {
  GetIngredientDestination,
  GetIngredientMeal,
  ListIngredientDestinations,
} from "#queries/ingredient-review";
import { Meal } from "@fridgedoor/domain/dinners";
import {
  AddListItems,
  AddListItemsResult,
  ListId,
  ListItemText,
  SharedList,
  SharedListDetail,
} from "@fridgedoor/domain/lists";
import { Effect, Layer, Option, Predicate, Result, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { AppRoute } from "../routes.ts";
import { ListsApi, MealsApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import "./ingredient-review.css";

const Indexes = Schema.Array(Schema.Int);

const Reviewed = Schema.Struct({
  meal: Meal.mapFields(({ id, name, version }) => ({ id, name, version })),
  list: SharedList,
  excluded: Indexes,
  lines: Schema.Array(ListItemText),
});

const sameReview = Schema.toEquivalence(Reviewed);

const Attempt = Schema.Struct({ review: Reviewed, payload: AddListItems });

const Phase = UiSchema.TaggedEnum({
  Picking: {},
  Reviewing: { attempt: Attempt },
  Sending: { attempt: Attempt },
  Unconfirmed: { attempt: Attempt },
  Sent: { listName: SharedList.fields.name, result: AddListItemsResult },
});

const Rejection = Schema.Literals(["changed", "read", "missing", "conflict"]);

const rejectionText: Record<typeof Rejection.Type, string> = {
  changed: "The meal or list changed. Review your selection again.",
  read: "Couldn’t check the latest meal and list. Try again.",
  missing: "This list is no longer available. Choose another list.",
  conflict: "The list rejected this batch. Review your selection before trying again.",
};

const Message = UiSchema.TaggedEnum({
  ClosedDialog: {},
  ClickedCloseUnconfirmed: {},
  ChangedList: { listId: Schema.NullOr(ListId) },
  ChangedIngredient: { index: Schema.Int, included: Schema.Boolean },
  ClickedLatestMeal: {},
  ClickedRefresh: {},
  ReceivedHouseholdChange: {},
  ClickedReview: {},
  PreparedReview: { attempt: Attempt },
  ClickedBack: {},
  ClickedAdd: {},
  RejectedSend: { reason: Rejection },
  UnconfirmedSend: {},
  ConfirmedSend: { result: AddListItemsResult },
});

export const IngredientReviewEvents = UiSchema.TaggedEnum({
  Closed: {},
  AddedIngredients: { listId: ListId, result: AddListItemsResult },
});

function ingredientRows(
  ingredients: Meal["ingredients"],
  items: (typeof SharedListDetail.Type)["items"],
  excluded: ReadonlyArray<number>,
) {
  const active = new Set(items.filter(({ checked }) => !checked).map(({ text }) => text));
  const seen = new Set<string>();

  return ingredients.map((text, index) => {
    const repeated = seen.has(text);
    const onList = active.has(text);
    seen.add(text);

    return {
      text,
      index,
      repeated,
      onList,
      included: !repeated && !onList && !excluded.includes(index),
    };
  });
}

function reviewOf(
  { id, name, version, ingredients }: Meal,
  { items, ...list }: typeof SharedListDetail.Type,
  excluded: ReadonlyArray<number>,
): typeof Reviewed.Type {
  return {
    meal: { id, name, version },
    list,
    excluded,
    lines: ingredientRows(ingredients, items, excluded)
      .filter(({ included }) => included)
      .map(({ text }) => text),
  };
}

const PrepareReview = Command.make(
  "ingredient-review/PrepareReview",
  { args: { review: Reviewed } },
  ({ review }) =>
    Effect.sync(() => {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const requestId = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

      return Message.PreparedReview({
        attempt: {
          review,
          payload: {
            requestId,
            skipActiveDuplicates: true,
            items: review.lines.map((text, index) => ({ id: `${requestId}-${index}`, text })),
          },
        },
      });
    }),
);

class RefreshReview extends Command.Service<RefreshReview>()("ingredient-review/RefreshReview", {
  args: {},
  invalidates: () => [ListIngredientDestinations, GetIngredientMeal, GetIngredientDestination],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class SendIngredients extends Command.Service<SendIngredients>()(
  "ingredient-review/SendIngredients",
  {
    args: { attempt: Attempt, retry: Schema.Boolean },
    success: Message,
    invalidates: ({ attempt }) => [
      GetIngredientDestination.entry({ listId: attempt.review.list.id }),
    ],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(Effect.all([MealsApi, ListsApi]), ([{ meals }, { lists }]) =>
      Effect.fnUntraced(function* ({ attempt, retry }) {
        const { review, payload } = attempt;
        const params = { listId: review.list.id };

        if (!retry) {
          const current = yield* Effect.result(
            Effect.all(
              [
                meals.get({ params: { mealId: review.meal.id } }),
                lists
                  .get({ params })
                  .pipe(
                    Effect.mapError((error) =>
                      Predicate.isTagged(error, "NotFound") ? ("missing" as const) : error,
                    ),
                  ),
              ],
              {
                concurrency: 2,
              },
            ).pipe(Effect.timeout("15 seconds")),
          );

          if (Result.isFailure(current)) {
            return Message.RejectedSend({
              reason:
                current.failure === "missing"
                  ? "missing"
                  : Predicate.isTagged(current.failure, "NotFound")
                    ? "changed"
                    : "read",
            });
          }

          if (!sameReview(review, reviewOf(...current.success, review.excluded))) {
            return Message.RejectedSend({ reason: "changed" });
          }
        }

        return yield* lists.addItems({ params, payload }).pipe(
          Effect.timeout("15 seconds"),
          Effect.match({
            onSuccess: (result) => Message.ConfirmedSend({ result }),
            onFailure: (error) => {
              if (Predicate.isTagged(error, "NotFound"))
                return Message.RejectedSend({ reason: "missing" });

              if (Predicate.isTagged(error, "Conflict"))
                return Message.RejectedSend({ reason: "conflict" });

              return Message.UnconfirmedSend();
            },
          }),
        );
      }),
    ),
  );
}

const Props = Schema.Struct({
  initialMeal: Meal,
  view: Schema.optional(Schema.String),
  triggerId: Schema.optionalKey(Schema.String),
  density: Schema.optionalKey(Schema.Literals(["standard", "wall"])),
});

const Model = Schema.Struct({
  mealId: Meal.fields.id,
  version: Meal.fields.version,
  listId: Schema.NullOr(ListId),
  excluded: Indexes,
  phase: Phase,
  rejection: Schema.NullOr(Rejection),
});

const queries = {
  lists: { query: ListIngredientDestinations, args: () => ({}), restore: false },
  destination: {
    query: GetIngredientDestination,
    args: ({ model }: { readonly model: typeof Model.Type }) =>
      model.listId === null ? undefined : { listId: model.listId },
    restore: false,
    dropPrevious: true,
  },
  meal: {
    query: GetIngredientMeal,
    args: ({ model }: { readonly model: typeof Model.Type }) => ({ mealId: model.mealId }),
    restore: false,
  },
} as const;

type ReviewQueries = {
  readonly lists: AsyncResult.AsyncResult<ReadonlyArray<SharedList>, "missing" | "unavailable">;
  readonly destination: AsyncResult.AsyncResult<
    typeof SharedListDetail.Type,
    "missing" | "unavailable"
  >;
  readonly meal: AsyncResult.AsyncResult<Meal, "missing" | "unavailable">;
};

function currentReview(
  model: typeof Model.Type,
  props: typeof Props.Type,
  { lists, destination, meal }: ReviewQueries,
) {
  if (
    props.initialMeal.id !== model.mealId ||
    !AsyncResult.isSuccess(lists) ||
    lists.waiting ||
    !AsyncResult.isSuccess(meal) ||
    meal.waiting ||
    meal.value.version !== model.version ||
    !AsyncResult.isSuccess(destination) ||
    destination.waiting ||
    destination.value.id !== model.listId ||
    !lists.value.some(({ id }) => id === model.listId)
  ) {
    return undefined;
  }

  return reviewOf(meal.value, destination.value, model.excluded);
}

function isPending(phase: typeof Phase.Type) {
  return Phase.guards.Sending(phase) || Phase.guards.Unconfirmed(phase);
}

function button(
  h: Html.H<typeof Message.Type>,
  label: string,
  message: typeof Message.Type,
  options?: { primary?: boolean; disabled?: boolean },
) {
  return h.button
    .attr("type", "button")
    .class(options?.primary === true ? "editor-button editor-primary" : "editor-button")
    .disabled(options?.disabled === true)
    .on("click", message)
    .children(label);
}

function readFailure(h: Html.H<typeof Message.Type>, text: string) {
  return h.div(
    h.p.attr("role", "alert").children(text),
    button(h, "Retry loading", Message.ClickedRefresh()),
  );
}

function picking(
  h: Html.H<typeof Message.Type>,
  model: typeof Model.Type,
  props: typeof Props.Type,
  reads: ReviewQueries,
) {
  const { lists, meal, destination } = reads;

  if (model.mealId !== props.initialMeal.id) {
    return h.p
      .attr("role", "alert")
      .children("The selected meal changed. Close this review and open the selected meal.");
  }

  if (AsyncResult.isFailure(meal)) {
    return Option.contains(AsyncResult.error(meal), "missing")
      ? h.p.attr("role", "alert").children("This meal is no longer available.")
      : readFailure(h, "Couldn’t load this meal.");
  }

  if (AsyncResult.isFailure(lists)) {
    return readFailure(h, "Couldn’t load lists.");
  }

  if (!AsyncResult.isSuccess(lists) || !AsyncResult.isSuccess(meal)) {
    return h.p.attr("role", "status").children("Loading meal and lists…");
  }

  if (meal.value.version !== model.version) {
    return h.div(
      h.p
        .attr("role", "status")
        .children("This meal changed. Load its latest ingredients to continue."),
      button(h, "Load latest ingredients", Message.ClickedLatestMeal(), { disabled: meal.waiting }),
    );
  }

  if (meal.value.ingredients.length === 0) {
    return h.p("This meal has no ingredients to add.");
  }

  if (lists.value.length === 0) {
    return h.div(
      h.p("Create a list before adding ingredients."),
      h.a
        .class("editor-button")
        .attr(
          "href",
          AppRoute.Lists.href({
            search: { view: props.view, density: props.density === "wall" ? "wall" : undefined },
          }),
        )
        .children("Open Lists"),
    );
  }

  const list = lists.value.find(({ id }) => id === model.listId);
  const review = currentReview(model, props, reads);

  const listRows =
    list !== undefined && AsyncResult.isSuccess(destination) && destination.value.id === list.id
      ? ingredientRows(meal.value.ingredients, destination.value.items, model.excluded)
      : undefined;

  return h.div(
    h.label.class("editor-field").children(
      "Destination list",
      h.select
        .value(list?.id ?? "")
        .on("change", ({ value }) => Message.ChangedList({ listId: value || null }))
        .children(
          h.option.attr("value", "").children("Choose a list"),
          lists.value.map(({ id, name }) => h.option.key(id).attr("value", id).children(name)),
        ),
    ),
    model.listId !== null &&
      list === undefined &&
      h.p
        .attr("role", "alert")
        .children("The selected list is no longer available. Choose another list."),
    list !== undefined &&
      AsyncResult.isFailure(destination) &&
      readFailure(h, "Couldn’t load the selected list."),
    list !== undefined &&
      listRows === undefined &&
      readWaiting(destination) &&
      h.p.attr("role", "status").children("Loading list…"),
    listRows !== undefined &&
      h.fieldset.children(
        h.legend("Ingredients to add"),
        h.p("Uncheck ingredients you already have."),
        h.ul.class("ingredient-review-lines").children(
          listRows.map(({ text, index, included, onList, repeated }) =>
            h.li.key(String(index)).children(
              h.label.class("editor-checkbox").children(
                h.input
                  .attrs({ type: "checkbox" })
                  .checked(included)
                  .disabled(onList || repeated)
                  .on("change", ({ checked }) =>
                    Message.ChangedIngredient({ index, included: checked }),
                  ),
                h.span(
                  h.span.class("ingredient-review-line").children(text),
                  onList && h.small(" Already on the list"),
                  repeated && h.small(" Repeated ingredient"),
                ),
              ),
            ),
          ),
        ),
        listRows.every(({ included }) => !included) &&
          h.p.attr("role", "status").children("No ingredients selected."),
      ),
    h.div.class("editor-actions").children(
      button(h, "Review selected ingredients", Message.ClickedReview(), {
        primary: true,
        disabled: review === undefined || review.lines.length === 0,
      }),
    ),
  );
}

/** Open for one reusable meal. Keep mounted while a send is being confirmed. */
export const IngredientReviewNoDeps = Html.component({
  name: "IngredientReview",
  props: Props,
  model: Model,
  message: Message,
  events: IngredientReviewEvents,
  queries,
  restore: false,
}).make({
  init: ({ props: { initialMeal } }) => ({
    mealId: initialMeal.id,
    version: initialMeal.version,
    listId: null,
    excluded: [],
    phase: Phase.Picking(),
    rejection: null,
  }),
  subscriptions: ({ model }) => [
    !Phase.guards.Sent(model.phase) &&
      Subscription.make(
        "household-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedHouseholdChange())),
      ),
  ],
  update: {
    ClickedCloseUnconfirmed: ($) =>
      Phase.guards.Unconfirmed($.model.phase) ? $.emit(IngredientReviewEvents.Closed()) : $.model,
    ClosedDialog: ($) =>
      isPending($.model.phase) ? $.model : $.emit(IngredientReviewEvents.Closed()),
    ChangedList: ($, { listId }) =>
      Phase.guards.Picking($.model.phase) ? $.evolve({ listId, rejection: null }) : $.model,
    ChangedIngredient: ($, { index, included }) => {
      if (!Phase.guards.Picking($.model.phase)) return $.model;

      const excluded = $.model.excluded.filter((oldIndex) => oldIndex !== index);

      return $.evolve({ excluded: included ? excluded : [...excluded, index], rejection: null });
    },
    ClickedLatestMeal: ($) => {
      const { meal } = $.queries;

      if (!Phase.guards.Picking($.model.phase) || !AsyncResult.isSuccess(meal) || meal.waiting) {
        return $.model;
      }

      return $.evolve({ version: meal.value.version, excluded: [], rejection: null });
    },
    ClickedRefresh: ($) => $.run(RefreshReview.make({})),
    ReceivedHouseholdChange: ($) => $.run(RefreshReview.make({})),
    ClickedReview: ($) => {
      if (!Phase.guards.Picking($.model.phase)) return $.model;

      const review = currentReview($.model, $.props, $.queries);

      return review === undefined || review.lines.length === 0
        ? $.model
        : $.run(PrepareReview.make({ review }));
    },
    PreparedReview: ($, { attempt }) => {
      const review = currentReview($.model, $.props, $.queries);

      return Phase.guards.Picking($.model.phase) &&
        review !== undefined &&
        sameReview(review, attempt.review)
        ? $.evolve({ phase: Phase.Reviewing({ attempt }), rejection: null })
        : $.model;
    },
    ClickedBack: ($) =>
      Phase.guards.Reviewing($.model.phase) ? $.evolve({ phase: Phase.Picking() }) : $.model,
    ClickedAdd: ($) => {
      const { phase } = $.model;

      if (Phase.guards.Unconfirmed(phase)) {
        return $.evolve({ phase: Phase.Sending({ attempt: phase.attempt }) }).run(
          SendIngredients.make({ attempt: phase.attempt, retry: true }),
        );
      }

      if (!Phase.guards.Reviewing(phase)) return $.model;

      const review = currentReview($.model, $.props, $.queries);

      if (review === undefined || !sameReview(review, phase.attempt.review)) return $.model;

      return $.evolve({ phase: Phase.Sending({ attempt: phase.attempt }) }).run(
        SendIngredients.make({ attempt: phase.attempt, retry: false }),
      );
    },
    RejectedSend: ($, { reason }) =>
      $.evolve({
        phase: Phase.Picking(),
        rejection: reason,
        listId: reason === "missing" ? null : $.model.listId,
      }).run(RefreshReview.make({})),
    UnconfirmedSend: ($) => {
      const { phase } = $.model;

      return Phase.guards.Sending(phase)
        ? $.evolve({ phase: Phase.Unconfirmed({ attempt: phase.attempt }) })
        : $.model;
    },
    ConfirmedSend: ($, { result }) => {
      const { phase } = $.model;

      if (!Phase.guards.Sending(phase)) return $.model;

      const { id, name } = phase.attempt.review.list;

      return $.evolve({ phase: Phase.Sent({ listName: name, result }) }).emit(
        IngredientReviewEvents.AddedIngredients({ listId: id, result }),
      );
    },
  },
  view: (h, model) => {
    const { phase, rejection } = model;
    const { initialMeal, triggerId, density } = h.props;

    return Dialog(h, {
      props: { open: true, triggerId: triggerId ?? null, disablePointerDismissal: true },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => Message.ClosedDialog(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        dialog.portal(h.div)?.children(
          dialog.backdrop(h.div.class("editor-backdrop")),
          dialog.viewport(h.div.class("editor-viewport ingredient-review-viewport")).children(
            dialog
              .popup(h.div.class("editor-panel ingredient-review"))
              .attr("data-density", density)
              .children(
                dialog.title(h.h2).children("Add ingredients"),
                dialog
                  .description(h.p)
                  .class("ingredient-review-meal")
                  .children(
                    AsyncResult.isSuccess(h.queries.meal)
                      ? h.queries.meal.value.name
                      : initialMeal.name,
                  ),
                rejection !== null &&
                  h.p
                    .class("editor-error")
                    .attr("role", "alert")
                    .children(rejectionText[rejection]),
                Phase.match(phase, {
                  Picking: () => picking(h, model, h.props, h.queries),
                  Reviewing: ({ attempt: { review } }) => {
                    const latest = currentReview(model, h.props, h.queries);
                    const changed = latest !== undefined && !sameReview(latest, review);

                    const waiting =
                      readWaiting(h.queries.lists) ||
                      readWaiting(h.queries.destination) ||
                      readWaiting(h.queries.meal);

                    const needsReview = changed || (latest === undefined && !waiting);

                    const unavailable =
                      Option.contains(AsyncResult.error(h.queries.lists), "unavailable") ||
                      Option.contains(AsyncResult.error(h.queries.meal), "unavailable") ||
                      Option.contains(AsyncResult.error(h.queries.destination), "unavailable");

                    return h.div(
                      h.p(`Add to ${review.list.name}`),
                      h.ul
                        .class("ingredient-review-lines")
                        .children(
                          review.lines.map((text) =>
                            h.li.key(text).class("ingredient-review-line").children(text),
                          ),
                        ),
                      needsReview &&
                        h.p
                          .attr("role", "alert")
                          .children(
                            unavailable
                              ? "Couldn’t check the latest meal and list. Go back to try again."
                              : "The meal or list changed. Go back to review the latest ingredients.",
                          ),
                      waiting &&
                        !needsReview &&
                        h.p.attr("role", "status").children("Checking the latest meal and list…"),
                      h.div.class("editor-actions").children(
                        button(h, "Back to ingredients", Message.ClickedBack()),
                        button(h, `Add ${review.lines.length} to list`, Message.ClickedAdd(), {
                          primary: true,
                          disabled: changed || latest === undefined,
                        }),
                      ),
                    );
                  },
                  Sending: ({ attempt }) =>
                    h.p.attr("role", "status").children(`Adding to ${attempt.review.list.name}…`),
                  Unconfirmed: ({ attempt }) =>
                    h.div(
                      h.p
                        .attr("role", "alert")
                        .children(
                          `Couldn’t confirm the add to ${attempt.review.list.name}. The items may already be on the list. Retry to confirm, or close and check the list before adding again.`,
                        ),
                      h.div
                        .class("editor-actions")
                        .children(
                          button(h, "Retry add", Message.ClickedAdd(), { primary: true }),
                          button(h, "Close without confirming", Message.ClickedCloseUnconfirmed()),
                        ),
                    ),
                  Sent: ({ listName, result }) =>
                    h.p
                      .attr("role", "status")
                      .children(
                        `${result.added.length} added to ${listName}.`,
                        result.skipped.length > 0 &&
                          ` ${result.skipped.length} already on the list or repeated.`,
                      ),
                }),
                !isPending(phase) &&
                  h.div.class("editor-actions").children(
                    dialog
                      .close(h.button.class("editor-button"))
                      .attr("type", "button")
                      .children(Phase.guards.Sent(phase) ? "Done" : "Close"),
                  ),
              ),
          ),
        ) ?? View.text(""),
    });
  },
});

export const IngredientReview = IngredientReviewNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListIngredientDestinations.layer,
      GetIngredientDestination.layer,
      GetIngredientMeal.layer,
      RefreshReview.layer,
      SendIngredients.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide([MealsApi.layer, ListsApi.layer])),
  ),
);
