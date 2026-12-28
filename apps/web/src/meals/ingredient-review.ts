import { DiscardQuestion } from "#components/discard-question";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import { Dialog, type DialogPart } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { IconButton } from "#components/ui/icon-button";
import { chevronLeft } from "#components/ui/icons/chevron-left";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { LinkButton } from "#components/ui/link-button";
import { List, ListRow } from "#components/ui/list-row";
import { Row } from "#components/ui/row";
import { Select } from "#components/ui/select";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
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
import { Command, Component, Subscription, UiSchema, type View } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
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
  Sending: { attempt: Attempt, retry: Schema.Boolean },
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
  KeptSelection: {},
  DiscardedSelection: {},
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
  asking: Schema.Boolean,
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

/** The content under the dialog's title, which takes focus when a pressed button goes away. */
const ReviewStep = Html.ref("IngredientReviewStep", "div");

const ReviewButton = Html.ref("IngredientReviewButton", "button");

const BackButton = Html.ref("IngredientBackButton", "button");

/** Scrolls the dialog's content back to its top, under the title. */
const showStepTop = HtmlCommand.scrollIntoView(ReviewStep, () => Component.noop, {
  block: "start",
});

const focusStep = HtmlCommand.focus(ReviewStep, () => Component.noop);

function status(h: Html.H<typeof Message.Type>, ...text: ReadonlyArray<string | false>) {
  return Text(h, { element: h.p.attr("role", "status"), children: text });
}

function problem(h: Html.H<typeof Message.Type>, message: string) {
  return Alert(h, { tone: "danger", live: true, message });
}

function readFailure(h: Html.H<typeof Message.Type>, message: string) {
  const retry = IconButton(h, {
    label: "Retry loading",
    icon: refreshCw,
    onPress: Message.ClickedRefresh(),
  });

  return Alert(h, { tone: "danger", live: true, message, action: retry });
}

/** The list and ingredients can be chosen: the meal and lists loaded and have something to add. */
function canPick(
  model: typeof Model.Type,
  props: typeof Props.Type,
  { lists, meal }: ReviewQueries,
) {
  return (
    model.mealId === props.initialMeal.id &&
    AsyncResult.isSuccess(meal) &&
    AsyncResult.isSuccess(lists) &&
    meal.value.version === model.version &&
    meal.value.ingredients.length > 0 &&
    lists.value.length > 0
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
    return problem(h, "The selected meal changed. Close this review and open the selected meal.");
  }

  if (AsyncResult.isFailure(meal)) {
    return Option.contains(AsyncResult.error(meal), "missing")
      ? problem(h, "This meal is no longer available.")
      : readFailure(h, "Couldn’t load this meal.");
  }

  if (AsyncResult.isFailure(lists)) {
    return readFailure(h, "Couldn’t load lists.");
  }

  if (!AsyncResult.isSuccess(lists) || !AsyncResult.isSuccess(meal)) {
    return status(h, "Loading meal and lists…");
  }

  if (meal.value.version !== model.version) {
    const latest = IconButton(h, {
      icon: refreshCw,
      label: "Load latest ingredients",
      disabled: meal.waiting,
      onPress: Message.ClickedLatestMeal(),
    });

    return Alert(h, {
      tone: "warning",
      live: true,
      message: "This meal changed. Load its latest ingredients to continue.",
      action: latest,
    });
  }

  if (meal.value.ingredients.length === 0) {
    return Text(h, { children: ["This meal has no ingredients to add."] });
  }

  if (lists.value.length === 0) {
    const open = LinkButton(h, {
      label: "Open Lists",
      href: AppRoute.Lists.href({
        search: { view: props.view, density: props.density === "wall" ? "wall" : undefined },
      }),
    });

    return Stack(h, {
      children: [
        Text(h, { children: ["Create a list before adding ingredients."] }),
        Row(h, { children: [open] }),
      ],
    });
  }

  const list = lists.value.find(({ id }) => id === model.listId);

  const listRows =
    list !== undefined && AsyncResult.isSuccess(destination) && destination.value.id === list.id
      ? ingredientRows(meal.value.ingredients, destination.value.items, model.excluded)
      : undefined;

  const listField = Field(h, {
    key: "destination-list",
    label: "Destination list",
    kind: "popup",
    control: (field) =>
      Select(h, {
        field,
        value: list?.id ?? null,
        placeholder: "Choose a list",
        options: lists.value.map(({ id, name }) => ({ value: id, label: name })),
        onSelect: (listId) => Message.ChangedList({ listId }),
      }),
  });

  return Stack(h, {
    children: [
      listField,
      model.listId !== null &&
        list === undefined &&
        problem(h, "The selected list is no longer available. Choose another list."),
      list !== undefined &&
        AsyncResult.isFailure(destination) &&
        readFailure(h, "Couldn’t load the selected list."),
      list !== undefined &&
        listRows === undefined &&
        readWaiting(destination) &&
        status(h, "Loading list…"),
      listRows !== undefined && ingredientChoices(h, listRows),
    ],
  });
}

function ingredientChoices(
  h: Html.H<typeof Message.Type>,
  listRows: ReturnType<typeof ingredientRows>,
) {
  return Field(h, {
    key: "ingredients",
    kind: "group",
    label: "Ingredients to add",
    control: (group) =>
      Stack(h, {
        element: group.group(h.div),
        gap: "small",
        children: [
          Text(h, { tone: "muted", children: ["Uncheck ingredients you already have."] }),
          Stack(h, {
            element: h.ul,
            gap: "xsmall",
            children: listRows.map(({ text, index, included, onList, repeated }) => {
              const notes = [onList && "Already on the list", repeated && "Repeated ingredient"]
                .filter((text) => text !== false)
                .join(". ");

              const hint = notes === "" ? undefined : notes;

              const line = Field(h, {
                key: String(index),
                memberOf: group,
                kind: "checkbox",
                label: text,
                hint,
                disabled: onList || repeated,
                control: (field) =>
                  Checkbox(h, {
                    field,
                    checked: included,
                    onToggle: (included) => Message.ChangedIngredient({ index, included }),
                  }),
              });

              return h.li.key(String(index)).class("ingredient-review-line").children(line);
            }),
          }),
          listRows.every(({ included }) => !included) && status(h, "No ingredients selected."),
        ],
      }),
  });
}

function reviewing(
  h: Html.H<typeof Message.Type>,
  model: typeof Model.Type,
  props: typeof Props.Type,
  reads: ReviewQueries,
  review: typeof Reviewed.Type,
) {
  const latest = currentReview(model, props, reads);
  const changed = latest !== undefined && !sameReview(latest, review);

  const waiting =
    readWaiting(reads.lists) || readWaiting(reads.destination) || readWaiting(reads.meal);

  const needsReview = changed || (latest === undefined && !waiting);

  const unavailable =
    Option.contains(AsyncResult.error(reads.lists), "unavailable") ||
    Option.contains(AsyncResult.error(reads.meal), "unavailable") ||
    Option.contains(AsyncResult.error(reads.destination), "unavailable");

  const back = IconButton(h, {
    icon: chevronLeft,
    label: "Back to ingredients",
    ref: BackButton,
    onPress: Message.ClickedBack(),
  });

  return Stack(h, {
    children: [
      Row(h, {
        children: [back, Text(h, { strong: true, children: [`Add to ${review.list.name}`] })],
        grow: "last",
      }),
      needsReview &&
        problem(
          h,
          unavailable
            ? "Couldn’t check the latest meal and list. Go back to try again."
            : "The meal or list changed. Go back to review the latest ingredients.",
        ),
      h.div.class("ingredient-review-line").children(
        List(h, {
          children: review.lines.map((text) => ListRow(h, { key: text, title: text })),
        }),
      ),
      waiting && !needsReview && status(h, "Checking the latest meal and list…"),
    ],
  });
}

/** The buttons of the current step. At most two, so they share one row. */
function stepActions(
  h: Html.H<typeof Message.Type>,
  model: typeof Model.Type,
  props: typeof Props.Type,
  reads: ReviewQueries,
  close: DialogPart<typeof Message.Type>,
): ReadonlyArray<View.Element<typeof Message.Type>> {
  const { phase } = model;

  const dismiss = () => Button(h, { key: "close", label: "Close", part: close });

  return Phase.match(phase, {
    Picking: () => {
      if (!canPick(model, props, reads)) return [dismiss()];

      const review = currentReview(model, props, reads);

      const next = Button(h, {
        key: "review",
        label: "Review",
        accessibleLabel: "Review selected ingredients",
        variant: "primary",
        ref: ReviewButton,
        disabled: review === undefined || review.lines.length === 0,
        onPress: Message.ClickedReview(),
      });

      return [dismiss(), next];
    },
    Reviewing: ({ attempt: { review } }) => {
      const latest = currentReview(model, props, reads);

      const add = Button(h, {
        key: "add",
        label: `Add ${review.lines.length}`,
        accessibleLabel: `Add ${review.lines.length} to list`,
        variant: "primary",
        disabled: latest === undefined || !sameReview(latest, review),
        onPress: Message.ClickedAdd(),
      });

      return [dismiss(), add];
    },
    Sending: ({ attempt, retry }) => [
      Button(h, {
        key: "add",
        label: retry ? "Retry add" : `Add ${attempt.review.lines.length}`,
        accessibleLabel: retry ? undefined : `Add ${attempt.review.lines.length} to list`,
        variant: "primary",
        pending: true,
      }),
    ],
    Unconfirmed: () => {
      const retry = Button(h, {
        key: "add",
        label: "Retry add",
        variant: "primary",
        onPress: Message.ClickedAdd(),
      });

      const abandon = Button(h, {
        key: "abandon",
        label: "Close without confirming",
        onPress: Message.ClickedCloseUnconfirmed(),
      });

      return [abandon, retry];
    },
    Sent: () => [Button(h, { key: "done", label: "Done", part: close })],
  });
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
    asking: false,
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
    ClosedDialog: ($) => {
      const { phase, listId, excluded, asking } = $.model;

      if (asking || Phase.guards.Sending(phase)) return $.model;

      if (Phase.guards.Sent(phase)) return $.emit(IngredientReviewEvents.Closed());

      return listId !== null || excluded.length > 0 || Phase.guards.Unconfirmed(phase)
        ? $.evolve({ asking: true })
        : $.emit(IngredientReviewEvents.Closed());
    },
    KeptSelection: ($) => $.evolve({ asking: false }),
    DiscardedSelection: ($) => ($.model.asking ? $.emit(IngredientReviewEvents.Closed()) : $.model),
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

      return $.evolve({ version: meal.value.version, excluded: [], rejection: null })
        .run(focusStep)
        .run(showStepTop);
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
      if ($.model.asking) return $.model;

      const review = currentReview($.model, $.props, $.queries);

      return Phase.guards.Picking($.model.phase) &&
        review !== undefined &&
        sameReview(review, attempt.review)
        ? $.evolve({ phase: Phase.Reviewing({ attempt }), rejection: null })
            .run(HtmlCommand.focus(BackButton, () => Component.noop))
            .run(showStepTop)
        : $.model;
    },
    ClickedBack: ($) =>
      Phase.guards.Reviewing($.model.phase)
        ? $.evolve({ phase: Phase.Picking() })
            .run(HtmlCommand.focus(ReviewButton, () => Component.noop))
            .run(showStepTop)
        : $.model,
    ClickedAdd: ($) => {
      if ($.model.asking) return $.model;

      const { phase } = $.model;

      if (Phase.guards.Unconfirmed(phase)) {
        return $.evolve({ phase: Phase.Sending({ attempt: phase.attempt, retry: true }) }).run(
          SendIngredients.make({ attempt: phase.attempt, retry: true }),
        );
      }

      if (!Phase.guards.Reviewing(phase)) return $.model;

      const review = currentReview($.model, $.props, $.queries);

      if (review === undefined || !sameReview(review, phase.attempt.review)) return $.model;

      return $.evolve({ phase: Phase.Sending({ attempt: phase.attempt, retry: false }) }).run(
        SendIngredients.make({ attempt: phase.attempt, retry: false }),
      );
    },
    RejectedSend: ($, { reason }) =>
      $.evolve({
        phase: Phase.Picking(),
        rejection: reason,
        listId: reason === "missing" ? null : $.model.listId,
      })
        .run(RefreshReview.make({}))
        .run(focusStep)
        .run(showStepTop),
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

      return $.evolve({ phase: Phase.Sent({ listName: name, result }) })
        .run(focusStep)
        .run(showStepTop)
        .emit(IngredientReviewEvents.AddedIngredients({ listId: id, result }));
    },
  },
  view: (h, model) => {
    const { phase, rejection } = model;
    const { initialMeal, triggerId } = h.props;

    const body = Phase.match(phase, {
      Picking: () => picking(h, model, h.props, h.queries),
      Reviewing: ({ attempt: { review } }) => reviewing(h, model, h.props, h.queries, review),
      Sending: ({ attempt }) => status(h, `Adding to ${attempt.review.list.name}…`),
      Unconfirmed: ({ attempt }) =>
        problem(
          h,
          `Couldn’t confirm the add to ${attempt.review.list.name}. The items may already be on the list. Retry to confirm, or close and check the list before adding again.`,
        ),
      Sent: ({ listName, result }) =>
        status(
          h,
          `${result.added.length} added to ${listName}.`,
          result.skipped.length > 0 && ` ${result.skipped.length} already on the list or repeated.`,
        ),
    });

    const content = h.div
      .ref(ReviewStep)
      .class("ingredient-review-step")
      .attrs({ tabindex: "-1", role: "group", "aria-label": "Add ingredients" })
      .children(
        Stack(h, { children: [rejection !== null && problem(h, rejectionText[rejection]), body] }),
      );

    return Dialog(h, {
      open: true,
      title: "Add to list",
      description: AsyncResult.isSuccess(h.queries.meal)
        ? h.queries.meal.value.name
        : initialMeal.name,
      triggerId: triggerId ?? null,
      keepOpenOnOutsidePress: true,
      onClose: Message.ClosedDialog(),
      children: [
        content,
        DiscardQuestion(h, {
          open: model.asking,
          unconfirmed: Phase.guards.Unconfirmed(phase),
          onKeep: Message.KeptSelection(),
          onDiscard: Message.DiscardedSelection(),
        }),
      ],
      actions: (close) => stepActions(h, model, h.props, h.queries, close),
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
