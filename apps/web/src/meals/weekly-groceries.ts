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
import { Command, Component, Mount, Subscription, UiSchema, View } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { AppRoute } from "../routes.ts";
import { ListsApi, MealsApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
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
  Sending: { payload: WeekGroceriesCommit },
  Unconfirmed: { payload: WeekGroceriesCommit, repeatedPress: Schema.Boolean },
  Sent: { receipt: WeekGroceriesReceipt },
});

const Problem = Schema.Literals(["changed", "missing", "prepare", "rejected"]);

/** A quick second tap on the same footer button can arrive after preparation completes. */
const confirmationPressDelayMs = 500;

const Message = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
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
  start: DateString,
  locale: Schema.String,
  density: Schema.optionalKey(Schema.Literals(["standard", "wall"])),
  view: Schema.optional(Schema.String),
});

const Model = Schema.Struct({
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

const canDismiss = ({ phase }: Model) =>
  !Phase.guards.Preparing(phase) &&
  !Phase.guards.Sending(phase) &&
  !Phase.guards.Unconfirmed(phase);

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
 */
const GuardWeeklyPress = Mount.makeStream("GuardWeeklyPress", {}, (button: HTMLButtonElement) =>
  Stream.callback<Message>((queue) =>
    Effect.callback<never>((_, signal) => {
      const view = button.ownerDocument.defaultView;

      if (!view) return;

      const options = { capture: true, signal };
      const readyAt = performance.now() + confirmationPressDelayMs;
      const enabled = () => button.getAttribute("aria-disabled") !== "true";
      let pointer = false;
      let space = false;

      view.addEventListener(
        "pointerdown",
        (event) => {
          if (event.isPrimary)
            pointer = event.target === button && enabled() && performance.now() >= readyAt;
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
          if (event.target !== button || event.detail === 0) return;
          const startedHere = pointer;
          pointer = false;

          if (startedHere) return;

          event.preventDefault();
          event.stopImmediatePropagation();
          Queue.offerUnsafe(queue, Message.RepeatedPress());
        },
        options,
      );
      button.addEventListener(
        "keydown",
        (event) => {
          if (event.key !== " " && event.key !== "Enter") return;

          if (event.repeat || !enabled()) event.preventDefault();

          if (event.key === " " && !event.repeat) space = enabled();
        },
        options,
      );
      button.addEventListener(
        "keyup",
        (event) => {
          if (event.key !== " ") return;

          if (!space) event.preventDefault();
          space = false;
        },
        options,
      );
    }),
  ),
);

const FocusReviewHeading = Mount.make(
  "FocusWeeklyGroceriesHeading",
  {
    args: {
      step: Schema.String,
      destination: Schema.Boolean,
      preparing: Schema.Boolean,
      confirming: Schema.Boolean,
      recovering: Schema.Boolean,
    },
  },
  (heading: HTMLElement, _, changes) => {
    let wasPreparing = false;
    let wasConfirming = false;

    return Stream.runForEach(changes, ({ destination, preparing, confirming }) =>
      Effect.sync(() => {
        const finishedPreparing = wasPreparing && !preparing;
        const sameConfirmation = wasConfirming && confirming;
        wasPreparing = preparing;
        wasConfirming = confirming;

        if (preparing) return;

        const panel = heading.closest(".weekly-groceries");

        if (finishedPreparing || confirming) {
          const footer = panel?.querySelector(".weekly-groceries-footer");

          const { activeElement, body } = heading.ownerDocument;

          if (
            !footer?.contains(activeElement) &&
            (!sameConfirmation || activeElement === panel || activeElement === body)
          ) {
            footer
              ?.querySelector<HTMLButtonElement>("[data-review-action]")
              ?.focus({ preventScroll: true });
          }

          if (!confirming || sameConfirmation) return;
        } else {
          const select = destination ? panel?.querySelector("select") : undefined;
          (select ?? heading).focus();
        }

        panel?.querySelector(".weekly-groceries-body")?.scrollTo(0, 0);
      }),
    ).pipe(Effect.as(Component.noop));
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

function action(
  h: Html.H<Message>,
  label: string,
  message: Message,
  options: { primary?: boolean; disabled?: boolean } = {},
) {
  return h.button
    .attrs({ type: "button", "aria-disabled": options.disabled ? "true" : undefined })
    .class(options.primary ? "editor-button editor-primary" : "editor-button")
    .on("click", () => (options.disabled ? undefined : message))
    .children(label);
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

  return h.section
    .class("weekly-groceries-plan")
    .attr("aria-label", "Seven dinners")
    .children(
      h.ol
        .attr("role", "list")
        .children(
          review.days.map(({ date, dinner }) =>
            h.li
              .key(date)
              .children(
                h.time.attr("datetime", date).children(format.format(Date.parse(date))),
                h.strong(dinnerLabel(dinner)),
                dinner !== null &&
                  h.small(
                    dinner.kind === "meal"
                      ? countLabel(dinner.ingredientCount, "ingredient line")
                      : "No ingredient lines",
                  ),
              ),
          ),
        ),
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

  return h.div.class("weekly-groceries-groups").children(
    review.ingredients.map(({ text, sources, count, activeMatchCount }) => {
      const lines = confirming ? sources.filter(({ id }) => selected.has(id)) : sources;

      if (lines.length === 0) return false;

      return h.section
        .key(text)
        .class("weekly-groceries-group")
        .children(
          h.div
            .class("weekly-groceries-group-title")
            .children(
              h.h4.class("weekly-groceries-text").children(text),
              h.small(
                `${confirming ? `${lines.length} of ` : ""}${countLabel(count, "line")} · ${activeMatchCount} on list`,
              ),
            ),
          h.ul.attr("role", "list").children(
            lines.map(({ id, date, line }) => {
              const day = days.get(date);
              const detail = `${day?.date ?? date} · ${day?.name ?? ""} · Line ${line}`;
              const haveIt = pantry.has(id);

              return h.li
                .key(id)
                .attr("data-pantry", haveIt ? "" : undefined)
                .children(
                  h.span(detail),
                  !confirming &&
                    h.div.class("weekly-groceries-line-actions").children(
                      h.label.class("editor-checkbox").children(
                        h.input
                          .attrs({ type: "checkbox", "aria-label": `Add ${text}, ${detail}` })
                          .checked(selected.has(id))
                          .disabled(locked)
                          .on("change", ({ checked }) =>
                            Message.ChangedLine({ id, checked, choice: "add" }),
                          ),
                        "Add",
                      ),
                      h.label.class("editor-checkbox").children(
                        h.input
                          .attrs({
                            type: "checkbox",
                            "aria-label": `In pantry, ${text}, ${detail}`,
                          })
                          .checked(haveIt)
                          .disabled(locked)
                          .on("change", ({ checked }) =>
                            Message.ChangedLine({ id, checked, choice: "pantry" }),
                          ),
                        "In pantry",
                      ),
                    ),
                );
            }),
          ),
        );
    }),
  );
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
    Closed: ($) => (canDismiss($.model) ? $.evolve(closedReview) : $.model),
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

      return $.evolve({ phase: Phase.Sending({ payload: phase.payload }) }).run(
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

    const recovery =
      problem === "missing"
        ? action(h, "Choose another list", Message.ClickedChooseList())
        : problem === "prepare" && !readRecovery
          ? action(h, "Retry review", Message.ClickedReview(), {
              primary: true,
              disabled: !ready || choices.selectedIds.length === 0,
            })
          : readRecovery
            ? action(h, "Retry loading", Message.ClickedReload(), {
                disabled: !online || readWaiting(h.queries.week) || readWaiting(h.queries.lists),
              })
            : action(h, "Load latest review", Message.ClickedLatest(), {
                disabled: !online || latest === undefined,
              });

    const primaryAction = editing
      ? action(
          h,
          preparing && phase.retry ? "Retry review" : "Review selection",
          Message.ClickedReview(),
          {
            primary: true,
            disabled: preparing || choices.selectedIds.length === 0 || !ready,
          },
        )
      : confirming &&
        action(
          h,
          `Add ${countLabel(phase.payload.selectedIds.length, "item")}`,
          Message.ClickedSend(),
          { primary: true, disabled: !ready },
        ).onMount(GuardWeeklyPress({}));

    const footerAction = problem !== null && !preparing ? recovery : primaryAction;

    const footerStatus =
      problem !== null
        ? h.p
            .attr("role", "alert")
            .class("weekly-groceries-notice")
            .children(problemText[problem], !online && " Reconnect to continue.")
        : !online && !Phase.guards.Sent(phase)
          ? h.p.attr("role", "status").children("You’re offline. Reconnect to continue.")
          : preparing
            ? h.p.attr("role", "status").children("Checking your selection…")
            : (editing || confirming) &&
              h.p
                .attr("aria-live", "polite")
                .attr("aria-atomic", "true")
                .children(
                  `${countLabel(choices.selectedIds.length, "line")} to add · ${choices.pantryExcludedIds.length} in pantry`,
                );

    return h.div.class("weekly-groceries-control").children(
      h.button
        .class("editor-button editor-primary weekly-groceries-trigger")
        .attrs({ id: triggerId, type: "button", "aria-haspopup": "dialog" })
        .on("click", Message.Opened())
        .children("Review week’s groceries"),
      start !== null &&
        Dialog(h, {
          props: { open: true, triggerId, disablePointerDismissal: true },
          onEmit: {
            RequestedOpen: () => undefined,
            RequestedClose: () => Message.Closed(),
            Settled: () => undefined,
          },
          view: (dialog) =>
            dialog.portal(h.div)?.children(
              dialog.backdrop(h.div.class("editor-backdrop")),
              dialog.viewport(h.div.class("editor-viewport weekly-groceries-viewport")).children(
                dialog
                  .popup(h.div.class("editor-panel weekly-groceries"))
                  .attr("data-density", density)
                  .children(
                    h.header.class("weekly-groceries-header").children(
                      dialog
                        .initialFocus(
                          dialog.title(
                            h.h2.attr("tabindex", "-1").onMount(
                              FocusReviewHeading({
                                step: editing
                                  ? `editing-${model.reviewStep}-${destinationFocus}`
                                  : phase._tag,
                                destination: editing && destinationFocus > 0,
                                preparing,
                                confirming,
                                recovering: confirming && problem !== null,
                              }),
                            ),
                          ),
                        )
                        .children(confirming ? "Confirm weekly groceries" : "Weekly groceries"),
                      dialog.description(h.p).children(calendarPeriodLabel(start, 7, locale)),
                    ),
                    h.div
                      .class("weekly-groceries-body")
                      .attrs({ role: "region", "aria-label": "Review details", tabindex: "0" })
                      .children(
                        editing &&
                          h.div.class("weekly-groceries-edit").children(
                            h.label.class("editor-field").children(
                              "Destination list",
                              h.select
                                .value(listId ?? "")
                                .disabled(preparing)
                                .on("change", ({ value }) =>
                                  Message.ChangedList({ listId: value || null }),
                                )
                                .children(
                                  h.option.attr("value", "").children("Choose a list"),
                                  destinations.map(({ id, name }) =>
                                    h.option.key(id).attr("value", id).children(name),
                                  ),
                                  listId !== null &&
                                    !destinations.some(({ id }) => id === listId) &&
                                    h.option
                                      .attr("value", listId)
                                      .children(
                                        priorDestination
                                          ? "Unavailable list"
                                          : listName || "Unavailable list",
                                      ),
                                ),
                            ),
                            AsyncResult.isSuccess(h.queries.lists) &&
                              destinations.length === 0 &&
                              h.p(
                                "Create a destination in ",
                                h.a
                                  .class("weekly-groceries-list-link")
                                  .attr(
                                    "href",
                                    AppRoute.Lists.href({
                                      search: {
                                        density: density === "wall" ? "wall" : undefined,
                                        view,
                                      },
                                    }),
                                  )
                                  .children("Lists"),
                                ".",
                              ),
                            observed === null &&
                              problem === null &&
                              (readWaiting(h.queries.week) || readWaiting(h.queries.lists)) &&
                              h.p
                                .attr("role", "status")
                                .children("Checking the dinner plan and destination…"),
                            priorDestination && h.p(`Showing the last review for ${listName}.`),
                            dropped > 0 &&
                              h.p
                                .attr("role", "status")
                                .children(
                                  `${countLabel(dropped, "choice")} cleared where recipe lines or list matches changed.`,
                                ),
                            observed !== null && weekOverview(h, observed, locale),
                            observed !== null &&
                              h.section.children(
                                h.h3("Ingredient lines"),
                                observed.ingredients.length === 0
                                  ? h.p("There are no recipe ingredients in this week’s plan.")
                                  : h.div(
                                      h.p(
                                        "Choose Add for each line you need, or In pantry if you have it. List matches count unchecked items with the same wording.",
                                      ),
                                      h.div.class("weekly-groceries-bulk").children(
                                        action(
                                          h,
                                          "Add all without matches",
                                          Message.SelectedUnmatched(),
                                          { disabled: preparing || priorDestination },
                                        ),
                                        action(h, "Clear selection", Message.ClearedSelection(), {
                                          disabled: preparing || choices.selectedIds.length === 0,
                                        }),
                                      ),
                                      ingredientGroups(
                                        h,
                                        observed,
                                        choices,
                                        locale,
                                        false,
                                        preparing || priorDestination,
                                      ),
                                    ),
                              ),
                          ),
                        confirming &&
                          observed !== null &&
                          h.section.children(
                            h.h3(`Add to ${listName}`),
                            h.p
                              .attr("aria-live", "polite")
                              .children(
                                phase.repeatedPress
                                  ? "Review the selected lines, then press Add again."
                                  : "Each selected line makes a separate list item.",
                              ),
                            ingredientGroups(h, observed, phase.payload, locale, true, true),
                          ),
                        Phase.guards.Sending(phase) &&
                          h.p.attr("role", "status").children(`Adding groceries to ${listName}…`),
                        Phase.guards.Unconfirmed(phase) &&
                          h.p
                            .attr("role", "alert")
                            .children(
                              phase.repeatedPress
                                ? `The add to ${listName} is still unconfirmed. No further action taken. Choose Retry add or Close without confirming again.`
                                : `Couldn’t confirm the add to ${listName}. Items may already be there. Retry the original send, or check the list before adding again.`,
                            ),
                        Phase.guards.Sent(phase) &&
                          h.p
                            .attr("role", "status")
                            .children(
                              `${countLabel(phase.receipt.added.length, "item")} added to ${listName}.`,
                            ),
                      ),
                    h.footer.class("weekly-groceries-footer").children(
                      footerStatus && footerStatus.key("status"),
                      confirming &&
                        action(h, "Back to ingredients", Message.ClickedBack()).key("back"),
                      h.div
                        .key("actions")
                        .class("editor-actions editor-action-pair")
                        .children(
                          Phase.guards.Sent(phase)
                            ? dialog
                                .close(h.button.class("editor-button"))
                                .key("done")
                                .onMount(GuardWeeklyPress({}))
                                .children("Done")
                            : (canDismiss(model) || preparing) &&
                                dialog
                                  .close(h.button.class("editor-button"))
                                  .key("close")
                                  .attr("aria-disabled", preparing ? "true" : undefined)
                                  .children("Close"),
                          footerAction &&
                            footerAction
                              .key(confirming && problem === null ? "send" : "primary")
                              .attr("data-review-action", ""),
                          Phase.guards.Unconfirmed(phase) &&
                            action(h, "Close without confirming", Message.ClosedUnconfirmed())
                              .key("close-unconfirmed")
                              .onMount(GuardWeeklyPress({})),
                          Phase.guards.Unconfirmed(phase) &&
                            action(h, "Retry add", Message.ClickedSend(), {
                              primary: true,
                              disabled: !online,
                            })
                              .key("retry")
                              .onMount(GuardWeeklyPress({})),
                        ),
                    ),
                  ),
              ),
            ) ?? View.text(""),
        }),
    );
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
