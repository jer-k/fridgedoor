import { DiscardQuestion } from "#components/discard-question";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { shoppingCart } from "#components/ui/icons/shopping-cart";
import { Checkbox } from "#components/ui/checkbox";
import { Dialog, type DialogPart } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { Grid } from "#components/ui/grid";
import { Heading } from "#components/ui/heading";
import { IconButton } from "#components/ui/icon-button";
import { chevronLeft } from "#components/ui/icons/chevron-left";
import { LinkButton } from "#components/ui/link-button";
import { Row } from "#components/ui/row";
import { Separator } from "#components/ui/separator";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Select } from "#components/ui/select";
import { readWaiting } from "#queries/retry-failed-read";
import { DateString } from "@fridgedoor/calendar/model";
import {
  WeekGroceriesCommit,
  WeekGroceriesReceipt,
  WeekGroceriesReview,
} from "@fridgedoor/domain/dinners";
import { ListId } from "@fridgedoor/domain/lists";
import { calendarDateLabel, calendarPeriodLabel } from "#domain/day-range";
import { GetIngredientDestination } from "#queries/ingredient-review";
import { GetGroupedList, GetSharedList, ListSharedLists } from "#queries/lists";
import { GetWeekGroceries } from "#queries/week-groceries";
import { Effect, Layer, Option, Predicate, Queue, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, Subscription, UiSchema, type View } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { AppRoute } from "../routes.ts";
import { ListsApi, MealsApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import { ForwardToSelect } from "../components/forward-to-select.ts";
import "./weekly-groceries.css";

const sourceIds = WeekGroceriesCommit.fields.pantryExcludedIds;

const Choices = Schema.Struct({ selectedIds: sourceIds, pantryExcludedIds: sourceIds });

const Phase = UiSchema.TaggedEnum({
  Editing: {},
  Preparing: { retry: Schema.Boolean },
  Confirming: {
    payload: WeekGroceriesCommit,
    repeatedPress: Schema.Boolean,
  },
  Sending: { payload: WeekGroceriesCommit, retry: Schema.Boolean },
  Unconfirmed: { payload: WeekGroceriesCommit, repeatedPress: Schema.Boolean },
  Sent: { receipt: WeekGroceriesReceipt },
});

const Problem = Schema.Literals(["changed", "missing", "prepare", "rejected"]);

/** A quick second tap on the same footer button can arrive after preparation completes. */
const confirmationPressDelayMs = 500;

const Message = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  DiscardedSelection: {},
  KeptSelection: {},
  ClosedUnconfirmed: {},
  ChangedList: { listId: Schema.NullOr(ListId) },
  ChangedConnectivity: { online: Schema.Boolean },
  ReceivedChange: {},
  SettledReview: {},
  ClickedChooseList: {},
  ClickedReload: {},
  ClickedLatest: {},
  ChangedLine: {
    id: sourceIds.value,
    choice: Schema.Literals(["add", "pantry"]),
    checked: Schema.Boolean,
  },
  SelectedUnmatched: {},
  ClearedSelection: {},
  ClickedReview: {},
  PreparedReview: { payload: WeekGroceriesCommit },
  FailedReview: { problem: Problem },
  ClickedBack: {},
  ClickedSend: {},
  RepeatedPress: {},
  FailedSend: { problem: Problem },
  UnconfirmedSend: {},
  ReceivedReceipt: { receipt: WeekGroceriesReceipt },
});

export { Message as WeeklyGroceriesMessage };

type Message = typeof Message.Type;

const sameReview = Schema.toEquivalence(WeekGroceriesReview);

const reviewWithoutPantry = (review: WeekGroceriesReview, reviewVersion: string) => ({
  ...review,
  reviewVersion,
  ingredients: review.ingredients.map((group) => ({
    ...group,
    sources: group.sources.map((source) => ({ ...source, pantryExcluded: false })),
  })),
});

class RefreshWeekGroceries extends Command.Service<RefreshWeekGroceries>()(
  "meals/RefreshWeekGroceries",
  {
    invalidates: () => [GetWeekGroceries, ListSharedLists],
  },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class PrepareWeekGroceries extends Command.Service<PrepareWeekGroceries>()(
  "meals/PrepareWeekGroceries",
  {
    args: { start: DateString, observed: WeekGroceriesReview, choices: Choices },
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(MealsApi, ({ dinners }) =>
      Effect.fnUntraced(
        function* ({ start, observed, choices }) {
          const listId = observed.destination.id;
          const payload = { start, listId, pantryExcludedIds: choices.pantryExcludedIds };
          const withPantry = yield* dinners.reviewWeekGroceries({ payload });

          const baseline =
            choices.pantryExcludedIds.length === 0
              ? withPantry
              : yield* dinners.reviewWeekGroceries({
                  payload: { ...payload, pantryExcludedIds: [] },
                });

          if (
            baseline.reviewVersion !== observed.reviewVersion ||
            !sameReview(baseline, reviewWithoutPantry(withPantry, baseline.reviewVersion))
          ) {
            return Message.FailedReview({ problem: "changed" });
          }

          return Message.PreparedReview({
            payload: {
              ...payload,
              selectedIds: choices.selectedIds,
              reviewVersion: withPantry.reviewVersion,
              requestId: crypto.getRandomValues(new Uint32Array(4)).join("-"),
            },
          });
        },
        Effect.timeout("15 seconds"),
        Effect.catch((error) =>
          Effect.succeed(
            Message.FailedReview({
              problem: Predicate.isTagged("NotFound")(error)
                ? "missing"
                : Predicate.isTagged("InvalidWeekGroceries")(error)
                  ? "changed"
                  : "prepare",
            }),
          ),
        ),
      ),
    ),
  );
}

class SendWeekGroceries extends Command.Service<SendWeekGroceries>()("meals/SendWeekGroceries", {
  args: { payload: WeekGroceriesCommit },
  success: Message,
  invalidates: ({ payload: { listId } }) => [
    ListSharedLists,
    GetSharedList.entry({ listId }),
    GetGroupedList.entry({ listId }),
    GetIngredientDestination.entry({ listId }),
  ],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      MealsApi,
      ({ dinners }) =>
        ({ payload }) =>
          dinners.commitWeekGroceries({ payload }).pipe(
            Effect.timeout("15 seconds"),
            Effect.match({
              onSuccess: (receipt) => Message.ReceivedReceipt({ receipt }),
              onFailure: (error) => {
                if (Predicate.isTagged("WeekGroceriesChanged")(error)) {
                  return Message.FailedSend({ problem: "changed" });
                }

                if (Predicate.isTagged("NotFound")(error)) {
                  return Message.FailedSend({ problem: "missing" });
                }

                if (
                  Predicate.isTagged("InvalidWeekGroceries")(error) ||
                  Predicate.isTagged("Conflict")(error)
                ) {
                  return Message.FailedSend({ problem: "rejected" });
                }

                return Message.UnconfirmedSend();
              },
            }),
          ),
    ),
  );
}

const Props = Schema.Struct({
  empty: Schema.optionalKey(Schema.Boolean),
  start: DateString,
  locale: Schema.String,
  density: Schema.optionalKey(Schema.Literals(["standard", "wall"])),
  view: Schema.optional(Schema.String),
});

const Model = Schema.Struct({
  asking: Schema.Boolean,
  start: Schema.NullOr(DateString),
  online: Schema.Boolean,
  listId: Schema.NullOr(ListId),
  observed: Schema.NullOr(WeekGroceriesReview),
  choices: Choices,
  phase: Phase,
  problem: Schema.NullOr(Problem),
  dropped: Schema.Natural,
  reviewStep: Schema.Natural,
  destinationFocus: Schema.Natural,
});

type Model = typeof Model.Type;

const emptyChoices: typeof Choices.Type = { selectedIds: [], pantryExcludedIds: [] };

const closedReview = {
  asking: false,
  start: null,
  listId: null,
  observed: null,
  choices: emptyChoices,
  phase: Phase.Editing(),
  problem: null,
  dropped: 0,
  reviewStep: 0,
  destinationFocus: 0,
};

const canEdit = ({ phase }: Model) => Phase.guards.Editing(phase);

function currentReview(
  { listId, start }: Model,
  result: AsyncResult.AsyncResult<WeekGroceriesReview, unknown>,
) {
  return AsyncResult.isSuccess(result) &&
    !result.waiting &&
    result.value.destination.id === listId &&
    result.value.days[0]?.date === start
    ? result.value
    : undefined;
}

function reviewProblem(
  model: Model,
  queries: {
    week: AsyncResult.AsyncResult<WeekGroceriesReview, typeof GetWeekGroceries.error.Type>;
    lists: AsyncResult.AsyncResult<
      typeof ListSharedLists.success.Type,
      typeof ListSharedLists.error.Type
    >;
  },
) {
  const { listId, observed, problem } = model;
  const { week, lists } = queries;
  const latest = currentReview(model, week);

  if (
    problem === "missing" ||
    Option.contains(AsyncResult.error(week), "missing") ||
    (listId !== null &&
      Option.exists(AsyncResult.value(lists), (destinations) =>
        destinations.every(({ id }) => id !== listId),
      ))
  )
    return "missing";

  if (
    problem === "changed" ||
    (observed !== null &&
      observed.destination.id === listId &&
      latest !== undefined &&
      latest.reviewVersion !== observed.reviewVersion)
  )
    return "changed";

  if (problem === "rejected") return problem;

  if (AsyncResult.isFailure(week) || AsyncResult.isFailure(lists)) return "read";

  return problem;
}

/**
 * A release can be retargeted after a review or retry is replaced by Add.
 * Only accept a press begun on the enabled action, including across live reads.
 * Keyboard and assistive clicks have no pointer and need no delay.
 *
 * Library buttons take no listeners, so this listens around the one button in
 * `wrapper`. While `busy`, the button shows a spinner and stays in place, so the
 * delay starts again once it is enabled.
 */
const GuardWeeklyPress = Mount.makeStream(
  "GuardWeeklyPress",
  { args: { busy: Schema.Boolean } },
  (wrapper: HTMLElement, _, changes) =>
    Stream.callback<Message>((queue) =>
      Effect.gen(function* () {
        const view = wrapper.ownerDocument.defaultView;

        if (!view) return;

        const listening = yield* Effect.acquireRelease(
          Effect.sync(() => new AbortController()),
          (controller) => Effect.sync(() => controller.abort()),
        );

        const options = { capture: true, signal: listening.signal };

        const enabled = () =>
          wrapper.querySelector("button")?.getAttribute("aria-disabled") !== "true";

        const onButton = (event: Event) => {
          const button = wrapper.querySelector("button");

          return button !== null && event.composedPath().includes(button);
        };

        let readyAt = performance.now() + confirmationPressDelayMs;
        let pointer = false;
        let space = false;
        let wasBusy = false;

        view.addEventListener(
          "pointerdown",
          (event) => {
            if (event.isPrimary)
              pointer = onButton(event) && enabled() && performance.now() >= readyAt;
          },
          options,
        );
        view.addEventListener(
          "pointercancel",
          () => {
            pointer = false;
          },
          options,
        );
        view.addEventListener(
          "click",
          (event) => {
            if (!onButton(event) || event.detail === 0) return;
            const startedHere = pointer;
            pointer = false;

            if (startedHere) return;

            event.preventDefault();
            event.stopImmediatePropagation();
            Queue.offerUnsafe(queue, Message.RepeatedPress());
          },
          options,
        );
        wrapper.addEventListener(
          "keydown",
          (event) => {
            if (event.key !== " " && event.key !== "Enter") return;

            if (event.repeat || !enabled()) event.preventDefault();

            if (event.key === " " && !event.repeat) space = enabled();
          },
          options,
        );
        wrapper.addEventListener(
          "keyup",
          (event) => {
            if (event.key !== " ") return;

            if (!space) event.preventDefault();
            space = false;
          },
          options,
        );

        yield* Stream.runForEach(changes, ({ busy }) =>
          Effect.sync(() => {
            if (wasBusy && !busy) {
              readyAt = performance.now() + confirmationPressDelayMs;
              pointer = false;
              space = false;
            }

            wasBusy = busy;
          }),
        );
      }),
    ),
);

/**
 * Moves focus as the dialog's steps change, on the labelled content under its
 * title, and shows that content from the top. Also scrolls a control focused
 * with the keyboard out from under the status that stays at the bottom.
 */
const FocusReviewContent = Mount.make(
  "FocusWeeklyGroceriesContent",
  {
    args: {
      step: Schema.String,
      destination: Schema.Boolean,
      preparing: Schema.Boolean,
      confirming: Schema.Boolean,
      recovering: Schema.Boolean,
      sending: Schema.Boolean,
    },
  },
  (content: HTMLElement, _, changes) => {
    let opening = true;
    let wasPreparing = false;
    let wasConfirming = false;

    const reveal = (event: FocusEvent) => {
      const target = content.ownerDocument.activeElement;
      const status = content.querySelector(".weekly-groceries-status");

      if (!target || status === null || status.contains(target) || event.target !== target) return;

      if (!target.matches(":focus-visible")) return;

      const bounds = target.getBoundingClientRect();
      const cover = status.getBoundingClientRect();

      if (bounds.bottom > cover.top && bounds.top < cover.bottom) {
        target.scrollIntoView({ block: "center" });
      }
    };

    const move = Stream.runForEach(changes, ({ destination, preparing, confirming, sending }) =>
      Effect.sync(() => {
        const first = opening;
        const finishedPreparing = wasPreparing && !preparing;
        const sameConfirmation = wasConfirming && confirming;
        opening = false;
        wasPreparing = preparing;
        wasConfirming = confirming;

        if (first || preparing) return;

        const popup = content.closest('[role="dialog"]');
        const { activeElement, body } = content.ownerDocument;
        const onAction = activeElement?.closest("[data-weekly-action]") != null;

        if (finishedPreparing || confirming) {
          if (
            !onAction &&
            (!sameConfirmation || activeElement === popup || activeElement === body)
          ) {
            popup
              ?.querySelector<HTMLButtonElement>("[data-review-action] button")
              ?.focus({ preventScroll: true });
          }

          if (!confirming || sameConfirmation) return;
        } else if (!(sending && onAction)) {
          const list = destination
            ? content.querySelector<HTMLElement>("[data-destination]")
            : null;

          (list ?? content).focus();
        }

        content.scrollIntoView({ block: "start" });
      }),
    );

    return Effect.acquireRelease(
      Effect.sync(() => content.addEventListener("focusin", reveal)),
      () => Effect.sync(() => content.removeEventListener("focusin", reveal)),
    ).pipe(Effect.andThen(move), Effect.as(Component.noop));
  },
);

const problemText: Record<typeof Problem.Type | "read", string> = {
  changed: "The dinner plan or destination changed.",
  missing: "This list is no longer available.",
  read: "Couldn’t check the latest plan and lists.",
  prepare: "Couldn’t check your selection. Your choices are still here.",
  rejected: "The list couldn’t accept this send.",
};

function countLabel(count: number, unit: string) {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

function dinnerLabel(dinner: WeekGroceriesReview["days"][number]["dinner"]) {
  switch (dinner?.kind) {
    case "meal":
      return dinner.name;
    case "text":
      return dinner.text;
    case "missingMeal":
      return "Recipe unavailable";
    default:
      return "No dinner planned";
  }
}

function weekOverview(h: Html.H<Message>, review: WeekGroceriesReview, locale: string) {
  const format = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    calendar: "gregory",
  });

  return h.section.attr("aria-label", "Seven dinners").children(
    Grid(h, {
      element: h.ol.attr("role", "list"),
      minColumn: "narrow",
      children: review.days.map(({ date, dinner }) =>
        Stack(h, {
          element: h.li.key(date),
          gap: "xsmall",
          children: [
            Text(h, {
              element: h.time.attr("datetime", date),
              tone: "muted",
              size: "caption",
              children: [format.format(Date.parse(date))],
            }),
            Text(h, { strong: true, children: [dinnerLabel(dinner)] }),
            dinner !== null &&
              Text(h, {
                size: "caption",
                tone: "muted",
                children: [
                  dinner.kind === "meal"
                    ? countLabel(dinner.ingredientCount, "ingredient line")
                    : "No ingredient lines",
                ],
              }),
          ],
        }),
      ),
    }),
  );
}

function ingredientGroups(
  h: Html.H<Message>,
  review: WeekGroceriesReview,
  choices: typeof Choices.Type,
  locale: string,
  confirming: boolean,
  locked: boolean,
) {
  const selected = new Set(choices.selectedIds);
  const pantry = new Set(choices.pantryExcludedIds);

  const days = new Map(
    review.days.map(({ date, dinner }) => [
      date,
      { date: calendarDateLabel(date, locale), name: dinnerLabel(dinner) },
    ]),
  );

  return Stack(h, {
    gap: "large",
    children: review.ingredients.map(({ text, sources, count, activeMatchCount }) => {
      const lines = confirming ? sources.filter(({ id }) => selected.has(id)) : sources;

      if (lines.length === 0) return false;

      return Stack(h, {
        element: h.section.key(text),
        gap: "small",
        children: [
          Separator(h),
          h.div.class("weekly-groceries-text").children(
            Row(h, {
              justify: "between",
              gap: "small",
              children: [
                Heading(h, { level: 4, size: "subtitle", children: [text] }),
                Text(h, {
                  tone: "muted",
                  size: "caption",
                  children: [
                    `${confirming ? `${lines.length} of ` : ""}${countLabel(count, "line")} · ${activeMatchCount} on list`,
                  ],
                }),
              ],
            }),
          ),
          Stack(h, {
            element: h.ul.attr("role", "list"),
            gap: "small",
            children: lines.map(({ id, date, line }) => {
              const day = days.get(date);
              const detail = `${day?.date ?? date} · ${day?.name ?? ""} · Line ${line}`;
              const haveIt = pantry.has(id);

              const add = Field(h, {
                key: `add-${id}`,
                kind: "checkbox",
                label: "Add",
                disabled: locked,
                control: (field) =>
                  Checkbox(h, {
                    field,
                    key: `add-${id}`,
                    checked: selected.has(id),
                    onToggle: (checked) => Message.ChangedLine({ id, checked, choice: "add" }),
                  }),
              });

              const inPantry = Field(h, {
                key: `pantry-${id}`,
                kind: "checkbox",
                label: "In pantry",
                disabled: locked,
                control: (field) =>
                  Checkbox(h, {
                    field,
                    key: `pantry-${id}`,
                    checked: haveIt,
                    onToggle: (checked) => Message.ChangedLine({ id, checked, choice: "pantry" }),
                  }),
              });

              return h.li
                .key(id)
                .class("weekly-groceries-source")
                .attr("data-pantry", haveIt ? "" : undefined)
                .children(
                  Row(h, {
                    justify: "between",
                    gap: "small",
                    children: [
                      Text(h, { children: [detail] }),
                      !confirming &&
                        Row(h, {
                          element: h.div.attrs({
                            role: "group",
                            "aria-label": `${text}, ${detail}`,
                          }),
                          gap: "xlarge",
                          children: [add, inPantry],
                        }),
                    ],
                  }),
                );
            }),
          }),
        ],
      });
    }),
  });
}

/** A review for the week selected in Meals. Opening pins that week through route and clock changes. */
export const WeeklyGroceriesNoDeps = Html.component({
  name: "WeeklyGroceries",
  props: Props,
  model: Model,
  message: Message,
  restore: false,
  queries: {
    lists: {
      query: ListSharedLists,
      args: ({ model }) => (model.start === null ? undefined : {}),
      restore: false,
    },
    week: {
      query: GetWeekGroceries,
      args: ({ model: { start, listId, phase } }) =>
        start === null || listId === null || Phase.guards.Sent(phase)
          ? undefined
          : { start, listId },
      restore: false,
      dropPrevious: true,
      onChange: (result) =>
        !result.waiting &&
        (AsyncResult.isSuccess(result) || Option.contains(AsyncResult.error(result), "missing"))
          ? Message.SettledReview()
          : undefined,
    },
  },
}).make({
  init: () => ({ ...closedReview, online: true }),
  subscriptions: ({ model }) => [
    HtmlSubscription.onConnectivity((online) => Message.ChangedConnectivity({ online })),
    model.start !== null &&
      model.online &&
      !Phase.guards.Sent(model.phase) &&
      Subscription.make(
        "weekly-groceries-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedChange())),
      ),
  ],
  update: {
    Opened: ($) =>
      $.model.start === null
        ? $.evolve({ start: $.props.start }).run(RefreshWeekGroceries.make({}))
        : $.model,
    Closed: ($) => {
      const { phase, asking, listId, choices } = $.model;

      if (asking || Phase.guards.Preparing(phase) || Phase.guards.Sending(phase)) return $.model;

      if (Phase.guards.Sent(phase)) return $.evolve(closedReview);

      return listId !== null ||
        choices.selectedIds.length > 0 ||
        choices.pantryExcludedIds.length > 0 ||
        Phase.guards.Unconfirmed(phase)
        ? $.evolve({ asking: true })
        : $.evolve(closedReview);
    },
    KeptSelection: ($) => $.evolve({ asking: false }),
    DiscardedSelection: ($) => ($.model.asking ? $.evolve(closedReview) : $.model),
    ClosedUnconfirmed: ($) =>
      Phase.guards.Unconfirmed($.model.phase) ? $.evolve(closedReview) : $.model,
    ChangedConnectivity: ($, { online }) =>
      online && !$.model.online && $.model.start !== null
        ? $.evolve({ online }).run(RefreshWeekGroceries.make({}))
        : $.evolve({ online }),
    ReceivedChange: ($) => $.run(RefreshWeekGroceries.make({})),
    ClickedReload: ($) => $.run(RefreshWeekGroceries.make({})),
    ChangedList: ($, { listId }) =>
      canEdit($.model) && listId !== $.model.listId
        ? $.evolve({
            listId,
            choices: { ...$.model.choices, selectedIds: [] },
            problem: null,
            dropped: 0,
          })
        : $.model,
    ClickedChooseList: ($) =>
      $.evolve({ phase: Phase.Editing(), destinationFocus: $.model.destinationFocus + 1 }),
    SettledReview: ($) => {
      const { observed, choices, problem } = $.model;
      const latest = currentReview($.model, $.queries.week);

      if (Option.contains(AsyncResult.error($.queries.week), "missing"))
        return problem === "missing" ? $.model : $.evolve({ problem: "missing" });

      if (latest === undefined) return $.model;

      if (observed?.destination.id !== latest.destination.id && canEdit($.model)) {
        const ids = new Set(
          latest.ingredients.flatMap(({ sources }) => sources.map(({ id }) => id)),
        );

        const pantryExcludedIds = choices.pantryExcludedIds.filter((id) => ids.has(id));

        return $.evolve({
          observed: latest,
          choices: { ...choices, pantryExcludedIds },
          dropped: choices.pantryExcludedIds.length - pantryExcludedIds.length,
          problem: null,
        });
      }

      if (observed !== null && latest.reviewVersion !== observed.reviewVersion)
        return $.evolve({ problem: "changed" });

      return problem === "missing" ? $.evolve({ problem: null }) : $.model;
    },
    ClickedLatest: ($) => {
      const latest = currentReview($.model, $.queries.week);
      const { phase, online } = $.model;

      if (
        !(canEdit($.model) || Phase.guards.Confirming(phase)) ||
        !online ||
        latest === undefined ||
        reviewProblem($.model, $.queries) === "missing"
      )
        return $.model;

      const previousMatchCounts = new Map(
        $.model.observed?.ingredients.map(({ text, activeMatchCount }) => [text, activeMatchCount]),
      );

      const ids = new Set(latest.ingredients.flatMap(({ sources }) => sources.map(({ id }) => id)));

      const reconsider = new Set(
        latest.ingredients.flatMap(({ text, activeMatchCount, sources }) =>
          activeMatchCount !== previousMatchCounts.get(text) ? sources.map(({ id }) => id) : [],
        ),
      );

      const { selectedIds, pantryExcludedIds } = $.model.choices;
      const selected = selectedIds.filter((id) => ids.has(id) && !reconsider.has(id));
      const pantry = pantryExcludedIds.filter((id) => ids.has(id));

      return $.evolve({
        observed: latest,
        choices: { selectedIds: selected, pantryExcludedIds: pantry },
        dropped: selectedIds.length + pantryExcludedIds.length - selected.length - pantry.length,
        phase: Phase.Editing(),
        problem: null,
        destinationFocus: 0,
        reviewStep: $.model.reviewStep + 1,
      });
    },
    ChangedLine: ($, { id, choice, checked }) => {
      const { observed, choices } = $.model;

      if (
        !canEdit($.model) ||
        observed?.destination.id !== $.model.listId ||
        !observed?.ingredients.some(({ sources }) => sources.some((source) => source.id === id))
      )
        return $.model;

      const selectedIds = choices.selectedIds.filter((current) => current !== id);
      const pantryExcludedIds = choices.pantryExcludedIds.filter((current) => current !== id);

      if (checked && choice === "add") selectedIds.push(id);

      if (checked && choice === "pantry") pantryExcludedIds.push(id);

      return $.evolve({ choices: { selectedIds, pantryExcludedIds } });
    },
    SelectedUnmatched: ($) => {
      const { observed, choices } = $.model;

      if (!canEdit($.model) || observed === null || observed.destination.id !== $.model.listId)
        return $.model;

      const pantry = new Set(choices.pantryExcludedIds);
      const selected = new Set(choices.selectedIds);

      for (const group of observed.ingredients) {
        if (group.activeMatchCount === 0) {
          for (const { id } of group.sources) if (!pantry.has(id)) selected.add(id);
        }
      }

      return $.evolve({ choices: { ...choices, selectedIds: [...selected] } });
    },
    ClearedSelection: ($) =>
      canEdit($.model) ? $.evolve({ choices: { ...$.model.choices, selectedIds: [] } }) : $.model,
    ClickedReview: ($) => {
      if ($.model.asking) return $.model;

      const { start, observed, choices } = $.model;
      const problem = reviewProblem($.model, $.queries);

      if (
        !canEdit($.model) ||
        start === null ||
        observed === null ||
        !$.model.online ||
        observed.destination.id !== $.model.listId ||
        currentReview($.model, $.queries.week) === undefined ||
        (problem !== null && problem !== "prepare") ||
        choices.selectedIds.length === 0
      )
        return $.model;

      const selected = new Set(choices.selectedIds);

      const orderedChoices = {
        ...choices,
        selectedIds: observed.ingredients.flatMap(({ sources }) =>
          sources.flatMap(({ id }) => (selected.has(id) ? [id] : [])),
        ),
      };

      return $.evolve({
        phase: Phase.Preparing({ retry: problem === "prepare" }),
        problem: null,
      }).run(PrepareWeekGroceries.make({ start, observed, choices: orderedChoices }));
    },
    PreparedReview: ($, { payload }) =>
      Phase.guards.Preparing($.model.phase)
        ? $.evolve({ phase: Phase.Confirming({ payload, repeatedPress: false }) })
        : $.model,
    FailedReview: ($, { problem }) =>
      Phase.guards.Preparing($.model.phase)
        ? $.evolve({
            phase: Phase.Editing(),
            problem: problem === "prepare" ? ($.model.problem ?? problem) : problem,
          }).run(RefreshWeekGroceries.make({}))
        : $.model,
    ClickedBack: ($) =>
      Phase.guards.Confirming($.model.phase)
        ? $.evolve({ phase: Phase.Editing(), destinationFocus: 0 })
        : $.model,
    RepeatedPress: ($) =>
      Phase.guards.Confirming($.model.phase)
        ? $.evolve({ phase: Phase.Confirming({ ...$.model.phase, repeatedPress: true }) })
        : Phase.guards.Unconfirmed($.model.phase)
          ? $.evolve({ phase: Phase.Unconfirmed({ ...$.model.phase, repeatedPress: true }) })
          : $.model,
    ClickedSend: ($) => {
      if ($.model.asking) return $.model;

      const { online, phase } = $.model;

      if (
        !online ||
        !(
          Phase.guards.Unconfirmed(phase) ||
          (Phase.guards.Confirming(phase) &&
            currentReview($.model, $.queries.week) !== undefined &&
            reviewProblem($.model, $.queries) === null)
        )
      )
        return $.model;

      const retry = Phase.guards.Unconfirmed(phase);

      return $.evolve({ phase: Phase.Sending({ payload: phase.payload, retry }) }).run(
        SendWeekGroceries.make({ payload: phase.payload }),
      );
    },
    FailedSend: ($, { problem }) =>
      Phase.guards.Sending($.model.phase)
        ? $.evolve({
            phase: Phase.Editing(),
            problem: $.model.problem === "missing" ? "missing" : problem,
            destinationFocus: 0,
          }).run(RefreshWeekGroceries.make({}))
        : $.model,
    UnconfirmedSend: ($) =>
      Phase.guards.Sending($.model.phase)
        ? $.evolve({
            phase: Phase.Unconfirmed({ payload: $.model.phase.payload, repeatedPress: false }),
          })
        : $.model,
    ReceivedReceipt: ($, { receipt }) =>
      Phase.guards.Sending($.model.phase) ? $.evolve({ phase: Phase.Sent({ receipt }) }) : $.model,
  },
  view: (h, model) => {
    const { start, online, observed, choices, phase, listId, dropped, destinationFocus } = model;
    const { density, locale, view } = h.props;
    const triggerId = h.id("review-week");
    const latest = currentReview(model, h.queries.week);
    const preparing = Phase.guards.Preparing(phase);
    const editing = canEdit(model) || preparing;
    const confirming = Phase.guards.Confirming(phase);
    const problem = editing || confirming ? reviewProblem(model, h.queries) : null;
    const ready = online && latest !== undefined;
    const listName = observed?.destination.name ?? "";
    const priorDestination = observed !== null && observed.destination.id !== listId;
    const destinations = Option.getOrElse(AsyncResult.value(h.queries.lists), () => []);

    const readRecovery =
      problem === "read" || (latest === undefined && !readWaiting(h.queries.week));

    const recovery = () => {
      if (problem === "missing") {
        return Button(h, {
          key: "primary",
          label: "Choose another list",
          variant: "primary",
          onPress: Message.ClickedChooseList(),
        });
      }

      if (problem === "prepare" && !readRecovery) {
        return Button(h, {
          key: "primary",
          label: "Try again",
          accessibleLabel: "Try again to review the selection",
          variant: "primary",
          disabled: !ready || choices.selectedIds.length === 0,
          onPress: Message.ClickedReview(),
        });
      }

      return readRecovery
        ? Button(h, {
            key: "primary",
            label: "Try again",
            accessibleLabel: "Try again to load weekly groceries",
            variant: "primary",
            disabled: !online || readWaiting(h.queries.week) || readWaiting(h.queries.lists),
            onPress: Message.ClickedReload(),
          })
        : Button(h, {
            key: "primary",
            label: "Load latest review",
            variant: "primary",
            disabled: !online || latest === undefined,
            onPress: Message.ClickedLatest(),
          });
    };

    const recovering = problem !== null && !preparing;

    /**
     * One button in the footer, inside an element of the page's own for listeners.
     * Recovery and "Review selection" share a key, so focus stays on the button
     * when one takes the other's place.
     */
    const action = (key: string) => h.div.key(key).attr("data-weekly-action", "");
    const reviewAction = (key: string) => action(key).attr("data-review-action", "");

    const footerButton = (element: ReturnType<typeof action>, button: View.Element<Message>) =>
      Stack(h, { element, children: [button] });

    const primary = () => {
      if (recovering) return footerButton(reviewAction("primary"), recovery());

      if (editing) {
        const review = Button(h, {
          key: "primary",
          label: preparing && phase.retry ? "Try again" : "Review",
          accessibleLabel:
            preparing && phase.retry ? "Try again to review the selection" : "Review selection",
          variant: "primary",
          disabled: preparing || choices.selectedIds.length === 0 || !ready,
          onPress: Message.ClickedReview(),
        });

        return footerButton(reviewAction("primary"), review);
      }

      if (confirming) {
        const add = Button(h, {
          key: "add",
          label: `Add ${countLabel(phase.payload.selectedIds.length, "item")}`,
          variant: "primary",
          disabled: !ready,
          onPress: Message.ClickedSend(),
        });

        return footerButton(reviewAction("send").onMount(GuardWeeklyPress({ busy: false })), add);
      }

      return undefined;
    };

    const actions = (close: DialogPart<Message>) => {
      if (Phase.guards.Sent(phase)) {
        const done = Button(h, { key: "done", label: "Done", part: close });

        return [footerButton(action("done").onMount(GuardWeeklyPress({ busy: false })), done)];
      }

      if (Phase.guards.Sending(phase)) {
        const sending = Button(h, {
          key: "add",
          label: phase.retry
            ? "Retry add"
            : `Add ${countLabel(phase.payload.selectedIds.length, "item")}`,
          variant: "primary",
          pending: true,
        });

        return [
          footerButton(
            reviewAction(phase.retry ? "retry" : "send").onMount(GuardWeeklyPress({ busy: true })),
            sending,
          ),
        ];
      }

      if (Phase.guards.Unconfirmed(phase)) {
        const retry = Button(h, {
          key: "add",
          label: "Retry add",
          variant: "primary",
          disabled: !online,
          onPress: Message.ClickedSend(),
        });

        const abandon = Button(h, {
          key: "abandon",
          label: "Close without confirming",
          onPress: Message.ClosedUnconfirmed(),
        });

        return [
          footerButton(
            action("close-unconfirmed").onMount(GuardWeeklyPress({ busy: false })),
            abandon,
          ),
          footerButton(reviewAction("retry").onMount(GuardWeeklyPress({ busy: false })), retry),
        ];
      }

      const dismiss = Button(h, {
        key: "close",
        label: "Close",
        part: close,
        disabled: preparing,
      });

      const next = primary();
      const closing = footerButton(action("close"), dismiss);

      return next === undefined ? [closing] : [closing, next];
    };

    const statusText = (message: string) =>
      Text(h, { element: h.p.attr("role", "status"), children: [message] });

    const status = () => {
      if (problem !== null) {
        const message = online
          ? problemText[problem]
          : `${problemText[problem]} Reconnect to continue.`;

        return Alert(h, { tone: "danger", live: true, message });
      }

      if (!online && !Phase.guards.Sent(phase)) {
        return statusText("You’re offline. Reconnect to continue.");
      }

      if (preparing) return statusText("Checking your selection…");

      return (
        (editing || confirming) &&
        Text(h, {
          element: h.p.attr("aria-live", "polite").attr("aria-atomic", "true"),
          children: [
            `${countLabel(choices.selectedIds.length, "line")} to add · ${choices.pantryExcludedIds.length} in pantry`,
          ],
        })
      );
    };

    const destination = () => {
      const chosen =
        listId !== null && !destinations.some(({ id }) => id === listId)
          ? [
              {
                value: listId,
                label: priorDestination ? "Unavailable list" : listName || "Unavailable list",
                disabled: true,
              },
            ]
          : [];

      const field = Field(h, {
        key: "destination",
        label: "Destination list",
        kind: "popup",
        disabled: preparing,
        control: (field) =>
          Select(h, {
            field,
            value: listId,
            placeholder: "Choose a list",
            options: [
              ...destinations.map(({ id, name }) => ({ value: id, label: name })),
              ...chosen,
            ],
            onSelect: (listId) => Message.ChangedList({ listId }),
          }),
      });

      return h.div
        .attr("tabindex", "-1")
        .attr("data-destination", "")
        .onMount(ForwardToSelect())
        .children(field);
    };

    const picking = () => {
      const selectUnmatched = Button(h, {
        label: "Add all without matches",
        disabled: preparing || priorDestination,
        onPress: Message.SelectedUnmatched(),
      });

      const clear = Button(h, {
        label: "Clear selection",
        disabled: preparing || choices.selectedIds.length === 0,
        onPress: Message.ClearedSelection(),
      });

      const openLists = LinkButton(h, {
        label: "Lists",
        href: AppRoute.Lists.href({
          search: { density: density === "wall" ? "wall" : undefined, view },
        }),
      });

      return Stack(h, {
        children: [
          destination(),
          AsyncResult.isSuccess(h.queries.lists) &&
            destinations.length === 0 &&
            Text(h, { children: ["Create a destination in ", openLists, "."] }),
          observed === null &&
            problem === null &&
            (readWaiting(h.queries.week) || readWaiting(h.queries.lists)) &&
            statusText("Checking the dinner plan and destination…"),
          priorDestination && Text(h, { children: [`Showing the last review for ${listName}.`] }),
          dropped > 0 &&
            statusText(
              `${countLabel(dropped, "choice")} cleared where recipe lines or list matches changed.`,
            ),
          observed !== null && weekOverview(h, observed, locale),
          observed !== null &&
            Stack(h, {
              element: h.section,
              children: [
                Heading(h, { level: 3, size: "subtitle", children: ["Ingredient lines"] }),
                observed.ingredients.length === 0
                  ? Text(h, { children: ["There are no recipe ingredients in this week’s plan."] })
                  : [
                      Text(h, {
                        children: [
                          "Choose Add for each line you need, or In pantry if you have it. List matches count unchecked items with the same wording.",
                        ],
                      }),
                      Row(h, { gap: "small", children: [selectUnmatched, clear] }),
                      ingredientGroups(
                        h,
                        observed,
                        choices,
                        locale,
                        false,
                        preparing || priorDestination,
                      ),
                    ],
              ],
            }),
        ],
      });
    };

    const confirmation = () => {
      if (!confirming || observed === null) return false;

      const back = IconButton(h, {
        label: "Back to ingredients",
        icon: chevronLeft,
        onPress: Message.ClickedBack(),
      });

      return Stack(h, {
        element: h.section,
        children: [
          Row(h, {
            gap: "small",
            grow: "last",
            children: [
              h.div.attr("data-weekly-action", "").children(back),
              Text(h, { element: h.h3, strong: true, children: [`Add to ${listName}`] }),
            ],
          }),
          Text(h, {
            tone: "muted",
            children: [calendarPeriodLabel(phase.payload.start, 7, locale)],
          }),
          Text(h, {
            element: h.p.attr("aria-live", "polite"),
            children: [
              phase.repeatedPress
                ? "Review the selected lines, then press Add again."
                : "Each selected line makes a separate list item.",
            ],
          }),
          ingredientGroups(h, observed, phase.payload, locale, true, true),
        ],
      });
    };

    const open = Button(h, {
      label: "Groceries",
      icon: shoppingCart,
      accessibleLabel: "Groceries for this week",
      variant: h.props.empty === true ? "primary" : undefined,
      id: triggerId,
      opensDialog: true,
      onPress: Message.Opened(),
    });

    /** Stays drawn while closed, so the library returns focus as it closes. */
    const dialog = () => {
      if (start === null) {
        return Dialog(h, {
          open: false,
          title: "Weekly groceries",
          triggerId,
          keepOpenOnOutsidePress: true,
          focusTitle: true,
          onClose: Message.Closed(),
          children: [],
          actions: () => [],
        });
      }

      const statusLine = status();

      const content = h.div
        .class("weekly-groceries")
        .attrs({ role: "region", "aria-label": "Review details", tabindex: "-1" })
        .onMount(
          FocusReviewContent({
            step: editing ? `editing-${model.reviewStep}-${destinationFocus}` : phase._tag,
            destination: editing && destinationFocus > 0,
            preparing,
            confirming,
            recovering: confirming && problem !== null,
            sending: Phase.guards.Sending(phase),
          }),
        )
        .children(
          Stack(h, {
            children: [
              editing && picking(),
              confirmation(),
              Phase.guards.Sending(phase) && statusText(`Adding groceries to ${listName}…`),
              Phase.guards.Unconfirmed(phase) &&
                Alert(h, {
                  tone: "danger",
                  live: true,
                  message: phase.repeatedPress
                    ? `The add to ${listName} is still unconfirmed. No further action taken. Choose Retry add or Close without confirming again.`
                    : `Couldn’t confirm the add to ${listName}. Items may already be there. Retry the original send, or check the list before adding again.`,
                }),
              Phase.guards.Sent(phase) &&
                statusText(
                  `${countLabel(phase.receipt.added.length, "item")} added to ${listName}.`,
                ),
              statusLine &&
                h.div
                  .key("status")
                  .class("weekly-groceries-status")
                  .attr("data-problem", problem === null ? undefined : "")
                  .children(statusLine),
            ],
          }),
        );

      return Dialog(h, {
        open: true,
        title: "Weekly groceries",
        description: editing ? calendarPeriodLabel(start, 7, locale) : undefined,
        triggerId,
        keepOpenOnOutsidePress: true,
        focusTitle: true,
        onClose: Message.Closed(),
        children: [
          content,
          DiscardQuestion(h, {
            open: model.asking,
            unconfirmed: Phase.guards.Unconfirmed(phase),
            onKeep: Message.KeptSelection(),
            onDiscard: Message.DiscardedSelection(),
          }),
        ],
        actions,
      });
    };

    return h.div.children(open, dialog());
  },
});

export const WeeklyGroceries = WeeklyGroceriesNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListSharedLists.layer,
      GetWeekGroceries.layer,
      RefreshWeekGroceries.layer,
      PrepareWeekGroceries.layer,
      SendWeekGroceries.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide([MealsApi.layer, ListsApi.layer])),
  ),
);
