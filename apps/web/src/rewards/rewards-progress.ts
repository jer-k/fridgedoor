import { GetMemberRewards, ListRewards } from "#queries/rewards";
import type { MemberRewards } from "@fridgedoor/domain/rewards";
import { Id } from "@fridgedoor/domain/shared";
import { Effect, Layer, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { RewardsApi } from "../services/api.ts";
import { HouseholdConnection } from "../services/household-changes.ts";
import "./rewards-progress.css";

const RetryArea = Schema.Literals(["account", "catalog"]);

const Message = UiSchema.TaggedEnum({
  ObservedAccount: {},
  ObservedCatalog: {},
  EndedCelebration: { key: Schema.String },
  ToggledCatalog: {},
  FocusedRetry: { area: RetryArea },
  BlurredRetry: { area: RetryArea },
  ClickedRetry: { area: RetryArea },
  RequestedRefresh: {},
  LostUpdates: {},
  ChangedConnectivity: { online: Schema.Boolean },
});

const GoalObservation = Schema.Struct({ key: Schema.String, reached: Schema.Boolean });

const ProgressHeading = Html.ref("RewardsProgressHeading", "h2");

const BrowseCatalog = Html.ref("BrowseRewardsCatalog", "button");

const focusAfterRetry = (area: typeof RetryArea.Type) =>
  area === "account"
    ? HtmlCommand.focus(ProgressHeading, () => Component.noop, { preventScroll: true })
    : HtmlCommand.focus(BrowseCatalog, () => Component.noop, { preventScroll: true });

export class RefreshRewardsProgress extends Command.Service<RefreshRewardsProgress>()(
  "rewards/RefreshRewardsProgress",
  {
    invalidates: () => [GetMemberRewards, ListRewards],
  },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

const canRetry = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  AsyncResult.isFailure(result) && !result.waiting;

function matchingAccount(
  result: AsyncResult.AsyncResult<MemberRewards, unknown>,
  memberId: string | null,
) {
  return AsyncResult.isSuccess(result) && result.value.memberId === memberId
    ? result.value
    : undefined;
}

const stars = (count: number) => `${count} ${count === 1 ? "star" : "stars"}`;

function activeGoal(account: MemberRewards) {
  const { goal, memberId, memberIncarnation, goalVersion, balance } = account;

  if (goal === null || goal.reward.archived) return null;

  return {
    key: JSON.stringify([
      memberId,
      memberIncarnation,
      goalVersion,
      goal.reward.id,
      goal.reward.version,
    ]),
    reached: goal.starsToGo === 0 && balance.shortfall === 0,
  };
}

export const RewardsProgressNoDeps = Html.component({
  name: "RewardsProgress",
  props: Schema.Struct({
    memberId: Schema.NullOr(Id),
    mode: Schema.Literals(["routine", "today"]),
    density: Schema.optional(Schema.Literal("wall")),
  }),
  model: Schema.Struct({
    online: Schema.Boolean,
    browsing: Schema.Boolean,
    observed: Schema.NullOr(GoalObservation),
    celebrated: Schema.NullOr(Schema.String),
    celebrating: Schema.NullOr(Schema.String),
    focusedRetry: Schema.NullOr(RetryArea),
  }),
  message: Message,
  restore: false,
  queries: {
    account: {
      query: GetMemberRewards,
      dropPrevious: true,
      args: ({ model, props }) =>
        model.online && props.memberId !== null ? { memberId: props.memberId } : undefined,
      onChange: () => Message.ObservedAccount(),
    },
    catalog: {
      query: ListRewards,
      dropPrevious: true,
      args: ({ model }) => (model.online && model.browsing ? {} : undefined),
      onChange: () => Message.ObservedCatalog(),
    },
  },
}).make({
  init: () => ({
    online: true,
    browsing: false,
    observed: null,
    celebrated: null,
    celebrating: null,
    focusedRetry: null,
  }),
  update: {
    ObservedAccount: ($) => {
      const result = $.queries.account;
      const account = $.model.online ? matchingAccount(result, $.props.memberId) : undefined;

      const goal = account === undefined || $.props.mode !== "routine" ? null : activeGoal(account);
      const previous = $.model.observed;

      const observed = result.waiting
        ? goal !== null && previous?.key === goal.key
          ? previous
          : null
        : goal;

      const crossed =
        !result.waiting &&
        observed?.reached === true &&
        previous?.key === observed.key &&
        !previous.reached &&
        $.model.celebrated !== observed.key;

      const next = $.evolve({
        observed,
        celebrating:
          observed?.reached && (crossed || $.model.celebrating === observed.key)
            ? observed.key
            : null,
        celebrated: crossed ? observed.key : $.model.celebrated,
      });

      return account !== undefined && $.model.focusedRetry === "account"
        ? next.evolve({ focusedRetry: null }).run(focusAfterRetry("account"))
        : next;
    },
    ObservedCatalog: ($) =>
      $.model.focusedRetry === "catalog" && AsyncResult.isSuccess($.queries.catalog)
        ? $.evolve({ focusedRetry: null }).run(focusAfterRetry("catalog"))
        : $.model,
    EndedCelebration: ($, { key }) =>
      $.model.celebrating === key ? $.evolve({ celebrating: null }) : $.model,
    ToggledCatalog: ($) => {
      if ($.props.mode !== "routine") return $.model;

      const next = $.evolve({ browsing: !$.model.browsing });

      return $.model.focusedRetry === "catalog"
        ? next.evolve({ focusedRetry: null }).run(focusAfterRetry("catalog"))
        : next;
    },
    FocusedRetry: ($, { area }) => $.evolve({ focusedRetry: area }),
    BlurredRetry: ($, { area }) =>
      $.model.focusedRetry === area ? $.evolve({ focusedRetry: null }) : $.model,
    ClickedRetry: ($, { area }) =>
      $.model.online &&
      $.props.memberId !== null &&
      (area === "account" || ($.props.mode === "routine" && $.model.browsing)) &&
      canRetry($.queries[area])
        ? $.run(RefreshRewardsProgress.make())
        : $.model,
    RequestedRefresh: ($) => ($.model.online ? $.run(RefreshRewardsProgress.make()) : $.model),
    LostUpdates: ($) =>
      $.model.online
        ? $.evolve({ observed: null, celebrating: null }).run(RefreshRewardsProgress.make())
        : $.model,
    ChangedConnectivity: ($, { online }) => {
      if (online === $.model.online) return $.model;

      const next = $.evolve({ online, observed: null, celebrating: null, focusedRetry: null });

      if (online || $.model.focusedRetry === null) return next;

      return next.run(focusAfterRetry($.model.focusedRetry));
    },
  },
  subscriptions: ({ model, props }) =>
    props.memberId === null
      ? []
      : [
          HtmlSubscription.onConnectivity((online) => Message.ChangedConnectivity({ online })),
          model.celebrating !== null &&
            Subscription.make("rewards-goal-celebration", model.celebrating, (key) =>
              Stream.fromEffect(
                Effect.sleep("5 seconds").pipe(Effect.as(Message.EndedCelebration({ key }))),
              ),
            ),
          model.online && HtmlSubscription.onWindow("focus", Message.RequestedRefresh()),
          model.online &&
            HtmlSubscription.onVisibility((visible) =>
              visible ? Message.RequestedRefresh() : undefined,
            ),
          model.online &&
            Subscription.make(
              "rewards-progress-changes",
              Stream.unwrap(HouseholdConnection).pipe(
                Stream.map((event) =>
                  event === "disconnected" ? Message.LostUpdates() : Message.RequestedRefresh(),
                ),
              ),
            ),
        ],
  view: (h, { online, browsing, celebrating }) => {
    const { density, memberId, mode } = h.props;
    const { account: accountRead, catalog: catalogRead } = h.queries;
    const account = online ? matchingAccount(accountRead, memberId) : undefined;
    const goal = account?.goal;
    const observation = account === undefined ? null : activeGoal(account);
    const reached = observation?.reached === true;
    const showCelebration = reached && celebrating === observation.key;
    const headingId = h.id("rewards-progress-heading");
    const catalogId = h.id("rewards-catalog");
    const heading = mode === "routine" ? h.h3 : h.h2;

    const retry = (area: typeof RetryArea.Type, waiting: boolean, label: string) =>
      h.button
        .class("editor-button")
        .attrs({ type: "button", "aria-disabled": waiting ? "true" : undefined })
        .on("focus", Message.FocusedRetry({ area }))
        .on("blur", Message.BlurredRetry({ area }))
        .on("click", Message.ClickedRetry({ area }))
        .children(label);

    const refreshing = (label: string) => h.p.class("rewards-progress-refreshing").children(label);

    const catalog = () => {
      if (!online) return h.p("Connect to see available rewards.");

      if (!AsyncResult.isSuccess(catalogRead))
        return h.div
          .attr("aria-busy", catalogRead.waiting ? "true" : undefined)
          .children(
            catalogRead.waiting || AsyncResult.isInitial(catalogRead)
              ? h.p("Loading rewards…")
              : h.p
                  .key("failure")
                  .attr("role", "alert")
                  .children("Couldn’t load available rewards."),
            AsyncResult.isFailure(catalogRead) &&
              retry("catalog", catalogRead.waiting, "Retry rewards catalog"),
          );

      const available = catalogRead.value.filter(({ archived }) => !archived);

      return h.div
        .class("rewards-progress-read")
        .attr("aria-busy", catalogRead.waiting ? "true" : undefined)
        .children(
          h.div
            .class("rewards-progress-reading")
            .attr("aria-hidden", catalogRead.waiting ? "true" : undefined)
            .children(
              available.length === 0
                ? h.p("There are no rewards available yet.")
                : h.ul
                    .class("rewards-progress-catalog")
                    .children(
                      available.map((reward) =>
                        h.li
                          .key(reward.id)
                          .children(
                            h.strong.attr("dir", "auto").children(reward.name),
                            h.span(stars(reward.starCost)),
                          ),
                      ),
                    ),
            ),
          catalogRead.waiting && refreshing("Loading rewards…"),
        );
    };

    const progress = () => {
      if (memberId === null)
        return h.p("Choose a person in the Today filter to see their rewards progress.");

      if (!online)
        return h.p.attr("role", "status").children("You’re offline. Connect to see your stars.");

      if (account === undefined) {
        const loading = accountRead.waiting || AsyncResult.isInitial(accountRead);

        return h.div
          .attr("aria-busy", accountRead.waiting ? "true" : undefined)
          .children(
            loading
              ? h.p("Checking your stars…")
              : h.p.key("failure").attr("role", "alert").children("Couldn’t check your stars."),
            AsyncResult.isFailure(accountRead) &&
              retry("account", accountRead.waiting, "Refresh rewards"),
          );
      }

      return h.div
        .class("rewards-progress-read")
        .attr("aria-busy", accountRead.waiting ? "true" : undefined)
        .children(
          h.div
            .class("rewards-progress-account", "rewards-progress-reading")
            .attr("aria-hidden", accountRead.waiting ? "true" : undefined)
            .children(
              mode === "today" && h.p.attr("dir", "auto").children(account.memberName),
              h.p(h.strong(`${stars(account.balance.available)} available`)),
              account.balance.shortfall > 0 &&
                h.p(`Your next ${stars(account.balance.shortfall)} will cover the shortfall.`),
              goal == null
                ? h.p("You don’t have a reward goal yet.")
                : h.div.class("rewards-progress-goal").children(
                    h.p("Goal · ", h.strong.attr("dir", "auto").children(goal.reward.name)),
                    goal.reward.archived
                      ? h.p("This reward is no longer available.")
                      : [
                          h.progress.attrs({
                            "aria-label": "Stars toward your reward goal",
                            max: String(goal.reward.starCost),
                            value: String(
                              Math.min(account.balance.available, goal.reward.starCost),
                            ),
                          }),
                          reached
                            ? h.p
                                .class("rewards-progress-reached")
                                .attr("data-celebrating", showCelebration ? "" : undefined)
                                .children(
                                  h.span.attr("aria-hidden", "true").children("★"),
                                  " Goal reached!",
                                )
                            : h.p(`${stars(goal.starsToGo)} to go`),
                        ],
                  ),
            ),
          accountRead.waiting && refreshing("Checking your stars…"),
        );
    };

    return h.section
      .class("rewards-progress", mode === "today" && "today-rewards-progress")
      .attrs({ "aria-labelledby": headingId, "data-density": density })
      .children(
        heading
          .ref(ProgressHeading)
          .attrs({ id: headingId, tabindex: "-1" })
          .children("Rewards progress"),
        progress(),
        mode === "routine" &&
          h.div.class("rewards-progress-browse").children(
            h.button
              .class("editor-button")
              .ref(BrowseCatalog)
              .attrs({
                type: "button",
                "aria-expanded": browsing ? "true" : "false",
                "aria-controls": catalogId,
              })
              .on("click", Message.ToggledCatalog())
              .children(browsing ? "Hide rewards" : "Browse rewards"),
            h.div
              .attrs({ id: catalogId, hidden: browsing ? undefined : "" })
              .children(browsing && catalog()),
          ),
        mode === "routine" &&
          h.p
            .class("rewards-progress-announcement")
            .attr("role", "status")
            .children(showCelebration && goal != null ? `Goal reached! ${goal.reward.name}` : null),
      );
  },
});

export const rewardsProgressLayer = Layer.mergeAll(
  RefreshRewardsProgress.layer,
  HouseholdConnection.layer,
  Layer.merge(GetMemberRewards.layer, ListRewards.layer).pipe(Layer.provide(RewardsApi.layer)),
);

export const RewardsProgress = RewardsProgressNoDeps.pipe(Component.provide(rewardsProgressLayer));
